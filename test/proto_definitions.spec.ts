import { loadSync } from "@grpc/proto-loader"
import { contractProto, contractProtoRoot } from "../src/infrastructure/mesh/contract_proto"

const LOADER = {
  keepCase: true,
  includeDirs: [contractProtoRoot()]
}

describe("the contracts this service serves", () => {
  it("loads identity.v1 and geo.v1 together, the way the server does", () => {
    const definition = loadSync(
      [contractProto("identity/v1/identity.proto"), contractProto("geo/v1/geo.proto")],
      LOADER
    )

    expect(definition["identity.v1.IdentityService"]).toBeDefined()
    expect(definition["geo.v1.GeocodingService"]).toBeDefined()
  })

  it("resolves an import from the contract root, not from the importing file", () => {
    const definition = loadSync(contractProto("identity/v1/identity.proto"), LOADER)

    expect(definition["common.v1.GeoPoint"]).toBeDefined()
  })

  it("fails without includeDirs, which is why they are passed", () => {
    expect(() =>
      loadSync(contractProto("identity/v1/identity.proto"), { keepCase: true })
    ).toThrow()
  })

  it("serves every method the server declares a handler for", () => {
    const definition = loadSync(
      [contractProto("identity/v1/identity.proto"), contractProto("geo/v1/geo.proto")],
      LOADER
    )

    const identity = definition["identity.v1.IdentityService"] as Record<string, unknown>
    const geo = definition["geo.v1.GeocodingService"] as Record<string, unknown>

    for (const method of [
      "ResolvePrincipal",
      "GetPrincipal",
      "GetUserProfile",
      "GetMerchantInfo",
      "GetCourierStanding",
      "MerchantsChangedSince",
      "ValidateToken"
    ]) {
      expect(identity[method]).toBeDefined()
    }

    for (const method of ["GeocodeAddress", "GeocodeAddresses"]) {
      expect(geo[method]).toBeDefined()
    }
  })

  it("carries may_sell on the merchant answer, which is what this service decides", () => {
    const definition = loadSync(contractProto("identity/v1/identity.proto"), LOADER)
    const response = definition["identity.v1.GetMerchantInfoResponse"] as {
      type: { field: Array<{ name: string; type: string }> }
    }

    const maySell = response.type.field.find((field) => field.name === "may_sell")

    expect(maySell).toBeDefined()
    expect(maySell?.type).toBe("TYPE_BOOL")
  })

  it("pages merchant changes on a cursor, not on an offset", () => {
    const definition = loadSync(contractProto("identity/v1/identity.proto"), LOADER)
    const cursor = definition["identity.v1.MerchantCursor"] as {
      type: { field: Array<{ name: string; type: string }> }
    }
    const record = definition["identity.v1.MerchantRecord"] as {
      type: { field: Array<{ name: string; type: string }> }
    }

    expect(cursor.type.field.map((field) => field.name)).toEqual([
      "updated_through",
      "last_principal_id",
      "transaction_id"
    ])
    expect(cursor.type.field.find((field) => field.name === "transaction_id")?.type).toBe("TYPE_UINT64")
    expect(record.type.field.map((field) => field.name)).toEqual([
      "principal_id",
      "store_name",
      "status",
      "may_sell",
      "updated_at"
    ])
  })

  it("loads insight.v1 InsightService ParseAddress for shadow address parsing", () => {
    const definition = loadSync(contractProto("insight/v1/insight.proto"), LOADER)
    const insight = definition["insight.v1.InsightService"] as Record<string, unknown>

    expect(insight).toBeDefined()
    expect(insight["ParseAddress"]).toBeDefined()
  })
})
