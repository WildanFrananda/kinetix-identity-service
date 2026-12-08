type InsightAddressShadowOutcome = "scored" | "unscored" | "error"

interface InsightParsedAddress {
  street: string
  number: string
  rt: string
  rw: string
  village: string
  district: string
  city: string
  province: string
  postalCode: string
}

type InsightAddressShadowResult =
  | {
      outcome: "scored"
      modelId: string
      modelVersion: string
      confidence: number
      parsed: InsightParsedAddress
    }
  | {
      outcome: "unscored"
      reason: string
    }
  | {
      outcome: "error"
      detail: string
    }

interface ParseAddressRequestWire {
  raw_address: string
}

interface ParsedAddressWire {
  street?: string
  number?: string
  rt?: string
  rw?: string
  village?: string
  district?: string
  city?: string
  province?: string
  postal_code?: string
}

interface ParseAddressResponseWire {
  outcome?: string | number
  unscored_reason?: string | number
  model_id?: string
  model_version?: string
  parsed?: ParsedAddressWire
  confidence?: number
}

export type {
  InsightAddressShadowOutcome,
  InsightAddressShadowResult,
  InsightParsedAddress,
  ParseAddressRequestWire,
  ParseAddressResponseWire,
  ParsedAddressWire
}
