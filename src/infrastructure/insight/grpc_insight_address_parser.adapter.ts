import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common"
import { ConfigService } from "@nestjs/config"
import {
  Client,
  type ChannelCredentials,
  type ServiceError,
  loadPackageDefinition
} from "@grpc/grpc-js"
import { loadSync } from "@grpc/proto-loader"
import type AddressParserShadowPort from "../../domain/ports/address_parser_shadow.port"
import type {
  InsightAddressShadowResult,
  ParseAddressRequestWire,
  ParseAddressResponseWire
} from "../../types/insight_address_shadow.type"
import { contractProto, contractProtoRoot } from "../mesh/contract_proto"
import { loadServiceIdentity, meshClientCredentials } from "../mesh/service_identity"

const SHADOW_DEADLINE_MS = 1500

interface InsightServiceGrpcClient extends Client {
  ParseAddress(
    request: ParseAddressRequestWire,
    options: { deadline: Date },
    callback: (error: ServiceError | null, response?: ParseAddressResponseWire) => void
  ): void
}

type InsightServiceCtor = new (
  address: string,
  credentials: ChannelCredentials,
  options?: Record<string, string | number>
) => InsightServiceGrpcClient

function loadInsightClientCtor(): InsightServiceCtor {
  const pkgDef = loadSync(contractProto("insight/v1/insight.proto"), {
    keepCase: true,
    longs: String,
    enums: String,
    defaults: true,
    oneofs: true,
    includeDirs: [contractProtoRoot()]
  })

  const loaded = loadPackageDefinition(pkgDef) as {
    insight?: { v1?: { InsightService?: InsightServiceCtor } }
  }

  const ctor = loaded.insight?.v1?.InsightService
  if (!ctor) {
    throw new Error("insight.v1.InsightService definition not found in kinetix-contracts")
  }

  return ctor
}

function mapWireResponse(response: ParseAddressResponseWire | undefined): InsightAddressShadowResult {
  if (!response) {
    return { outcome: "error", detail: "empty response from insight service" }
  }

  const isScored =
    response.outcome === "SCORING_OUTCOME_SCORED" || response.outcome === 1

  if (!isScored) {
    const reason =
      typeof response.unscored_reason === "string" && response.unscored_reason.length > 0
        ? response.unscored_reason
        : String(response.unscored_reason ?? "UNSCORED_REASON_UNSPECIFIED")
    return { outcome: "unscored", reason }
  }

  const parsed = response.parsed ?? {}
  return {
    outcome: "scored",
    modelId: response.model_id ?? "",
    modelVersion: response.model_version ?? "",
    confidence: typeof response.confidence === "number" ? response.confidence : 0,
    parsed: {
      street: parsed.street ?? "",
      number: parsed.number ?? "",
      rt: parsed.rt ?? "",
      rw: parsed.rw ?? "",
      village: parsed.village ?? "",
      district: parsed.district ?? "",
      city: parsed.city ?? "",
      province: parsed.province ?? "",
      postalCode: parsed.postal_code ?? ""
    }
  }
}

@Injectable()
class GrpcInsightAddressParserAdapter implements AddressParserShadowPort, OnModuleDestroy {
  private readonly logger = new Logger(GrpcInsightAddressParserAdapter.name)
  private readonly target: string
  private readonly pkiDir: string | undefined
  private readonly targetNameOverride: string | undefined
  private client: InsightServiceGrpcClient | null = null

  constructor(config: ConfigService) {
    this.target = (config.get<string>("INSIGHT_GRPC_TARGET") ?? "").trim()
    this.pkiDir = config.get<string>("KINETIX_PKI_DIR")
    this.targetNameOverride = config.get<string>("INSIGHT_GRPC_TLS_SERVER_NAME")?.trim() || undefined
  }

  async parseInShadow(rawAddress: string): Promise<InsightAddressShadowResult> {
    if (this.target.length === 0) {
      return { outcome: "unscored", reason: "SHADOW_DISABLED" }
    }

    let client: InsightServiceGrpcClient
    try {
      client = this.getOrCreateClient()
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      this.logger.warn(`insight shadow client unavailable: ${detail}`)
      return { outcome: "error", detail }
    }

    const deadline = new Date(Date.now() + SHADOW_DEADLINE_MS)

    return new Promise<InsightAddressShadowResult>((resolve) => {
      client.ParseAddress({ raw_address: rawAddress }, { deadline }, (error, response) => {
        if (error) {
          resolve({ outcome: "error", detail: error.message })
          return
        }

        resolve(mapWireResponse(response))
      })
    })
  }

  onModuleDestroy(): void {
    if (this.client) {
      this.client.close()
      this.client = null
    }
  }

  private getOrCreateClient(): InsightServiceGrpcClient {
    if (this.client) {
      return this.client
    }

    const Ctor = loadInsightClientCtor()
    const credentials = meshClientCredentials(loadServiceIdentity(this.pkiDir))
    const options = this.targetNameOverride
      ? { "grpc.ssl_target_name_override": this.targetNameOverride }
      : undefined
    this.client = new Ctor(this.target, credentials, options)
    return this.client
  }
}

export { GrpcInsightAddressParserAdapter, mapWireResponse }
export default GrpcInsightAddressParserAdapter
