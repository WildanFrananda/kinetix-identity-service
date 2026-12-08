import type { InsightAddressShadowResult } from "../../types/insight_address_shadow.type"

interface AddressParserShadowPort {
  parseInShadow(rawAddress: string): Promise<InsightAddressShadowResult>
}

export default AddressParserShadowPort
