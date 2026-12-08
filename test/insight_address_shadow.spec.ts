import { ConfigService } from "@nestjs/config"
import GeocodingUsecaseService from "../src/application/services/geocoding_usecase.service"
import type AddressParserShadowPort from "../src/domain/ports/address_parser_shadow.port"
import type GeocodedAddressRepositoryPort from "../src/domain/ports/geocoded_address_repository.port"
import type GeocodingProviderPort from "../src/domain/ports/geocoding_provider.port"
import {
  GrpcInsightAddressParserAdapter,
  mapWireResponse
} from "../src/infrastructure/insight/grpc_insight_address_parser.adapter"
import { metricsRegistry } from "../src/infrastructure/observability/metrics_registry"
import type { GeocodeFailure, ProviderPoint } from "../src/types/geo.type"
import type { InsightAddressShadowResult } from "../src/types/insight_address_shadow.type"

const JAKARTA: ProviderPoint = {
  latitude: -6.1754,
  longitude: 106.8272,
  precision: "ROOFTOP",
  displayName: "Jl. Mawar No. 12, Menteng, Jakarta Pusat"
}

class StubProvider implements GeocodingProviderPort {
  async lookup(): Promise<ProviderPoint | GeocodeFailure> {
    return JAKARTA
  }
}

class StubCache implements GeocodedAddressRepositoryPort {
  private readonly stored = new Map<string, ProviderPoint>()

  async findByQuery(query: string): Promise<ProviderPoint | null> {
    return this.stored.get(query) ?? null
  }

  async remember(query: string, _provider: string, point: ProviderPoint): Promise<void> {
    this.stored.set(query, point)
  }

  async forget(query: string): Promise<void> {
    this.stored.delete(query)
  }
}

class StubAddressShadow implements AddressParserShadowPort {
  public readonly calls: string[] = []

  constructor(
    private readonly response: InsightAddressShadowResult | null = null,
    private readonly throwsError: Error | null = null
  ) {}

  async parseInShadow(rawAddress: string): Promise<InsightAddressShadowResult> {
    this.calls.push(rawAddress)
    if (this.throwsError) {
      throw this.throwsError
    }
    return (
      this.response ?? {
        outcome: "scored",
        modelId: "indonesian-address-crf",
        modelVersion: "1.0.0",
        confidence: 0.985,
        parsed: {
          street: "Jl. Mawar",
          number: "12",
          rt: "003",
          rw: "005",
          village: "",
          district: "Menteng",
          city: "Jakarta Pusat",
          province: "",
          postalCode: "10310"
        }
      }
    )
  }
}

async function flushMicrotasks(): Promise<void> {
  await new Promise((resolve) => setImmediate(resolve))
}

describe("insight address parser shadow integration", () => {
  it("observes shadow parse without altering geocoding output and increments metrics", async () => {
    const shadow = new StubAddressShadow()
    const svc = new GeocodingUsecaseService(new StubProvider(), new StubCache(), shadow)

    const outcome = await svc.geocode({
      streetAddress: "jln mawar no.12 rt3/rw5 menteng",
      city: "jakpus",
      postalCode: "10310"
    })
    await flushMicrotasks()

    expect(outcome.geocoded).toBe(true)
    if (!outcome.geocoded) return
    expect(outcome.location).toEqual({ latitude: -6.1754, longitude: 106.8272 })
    expect(shadow.calls).toEqual(["jln mawar no.12 rt3/rw5 menteng, jakpus, 10310"])

    const metricsText = await metricsRegistry.metrics()
    expect(metricsText).toContain('kinetix_identity_address_shadow_parses_total{outcome="scored"}')
  })

  it("never breaks geocoding when shadow parser rejects", async () => {
    const shadow = new StubAddressShadow(null, new Error("insight service unavailable"))
    const svc = new GeocodingUsecaseService(new StubProvider(), new StubCache(), shadow)

    const outcome = await svc.geocode({ streetAddress: "Jl. Sudirman No. 10", city: "Jakarta" })
    await flushMicrotasks()

    expect(outcome.geocoded).toBe(true)
    expect(shadow.calls).toHaveLength(1)
  })

  it("skips network when INSIGHT_GRPC_TARGET is unset", async () => {
    const adapter = new GrpcInsightAddressParserAdapter(new ConfigService({}))

    const result = await adapter.parseInShadow("jln mawar no 12 jakpus")

    expect(result).toEqual({ outcome: "unscored", reason: "SHADOW_DISABLED" })
    adapter.onModuleDestroy()
  })

  it("maps scored, unscored, and empty ParseAddressResponse wire payloads", () => {
    const scored = mapWireResponse({
      outcome: "SCORING_OUTCOME_SCORED",
      model_id: "indonesian-address-crf",
      model_version: "1.0.0",
      confidence: 0.99,
      parsed: {
        street: "Jl. Mawar",
        number: "12",
        rt: "003",
        rw: "005",
        village: "",
        district: "Menteng",
        city: "Jakarta Pusat",
        province: "",
        postal_code: "10310"
      }
    })
    expect(scored.outcome).toBe("scored")
    if (scored.outcome === "scored") {
      expect(scored.parsed.postalCode).toBe("10310")
      expect(scored.parsed.city).toBe("Jakarta Pusat")
    }

    const unscored = mapWireResponse({
      outcome: "SCORING_OUTCOME_UNSCORED",
      unscored_reason: "UNSCORED_REASON_MODEL_UNAVAILABLE"
    })
    expect(unscored).toEqual({
      outcome: "unscored",
      reason: "UNSCORED_REASON_MODEL_UNAVAILABLE"
    })

    const empty = mapWireResponse(undefined)
    expect(empty.outcome).toBe("error")
  })
})
