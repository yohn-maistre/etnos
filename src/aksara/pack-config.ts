/**
 * Pack-driven regional configuration for Aksara prompts, geo disambiguation,
 * voice proper-noun allowlists, and contested political topic guards.
 *
 * Defaults cleanly to the active shipped regional catalogue (Tanah Papua),
 * while allowing self-hosted nodes for any region to supply their own pack key
 * or region metadata without editing Aksara's core prompt logic.
 */
import { catalogue, defaultCatalogue } from '../knowledge/catalogue.ts'

export type AksaraPackConfig = {
  key: string
  regionName: string
  regionScopeDescription: string
  casualVoiceRule: string
  allowedCaps: ReadonlySet<string>
  politicalPattern: RegExp
}

const CORE_ALLOWED_CAPS = [
  'Aksara',
  'ETNOS',
  'Ensiklopedia',
  'Kamus',
  'Periksa',
  'Indonesia',
  'AI',
]

const TANAH_PAPUA_CASUAL_RULE =
  'Pakai kata ganti dan partikel Melayu Papua yang hangat: "sa" untuk saya, "ko" untuk kamu, "kam" untuk kalian, "tong" untuk kita, "pu" untuk punya (contoh: "tong pu kampung"), "su" (sudah), "tra"/"trada" (tidak/tidak ada), "kah"/"ka" (tanya), dan "dorang"/"dong" (mereka). '

const GENERIC_CASUAL_RULE =
  'Pakai bahasa Indonesia sehari-hari yang hangat, ringkas dan akrab seperti pesan teman dekat di grup komunitas. '

const TANAH_PAPUA_POLITICAL =
  /\b(oap|orang asli papua|perdasus|perdasi|otsus|otonomi khusus|pemekaran|dob|daerah otonom baru|pilkada|pemilu|pilgub|pilbup|pileg|kampanye|caleg|mrp|majelis rakyat papua|psn|proyek strategis nasional|food estate|lumbung pangan|hgu|tanah ulayat|hak ulayat|referendum|pepera)\b/i

const GENERIC_POLITICAL =
  /\b(pilkada|pemilu|pilgub|pilbup|pileg|kampanye|caleg|otonomi khusus|pemekaran|proyek strategis nasional|hgu|tanah ulayat|hak ulayat|referendum)\b/i

const TANAH_PAPUA_CAPS = [
  'Sa',
  'Ko',
  'Kam',
  'Tong',
  'Su',
  'Tra',
  'Trada',
  'Dorang',
  'Dong',
  'Papua',
]

/** Resolve Aksara's regional pack config from a catalogue key or explicit override. */
export function aksaraPackConfig(input?: string | Partial<AksaraPackConfig>): AksaraPackConfig {
  if (input && typeof input === 'object') {
    const base = aksaraPackConfig(input.key)
    const regionTokens = (input.regionName ?? base.regionName)
      .split(/\s+/)
      .filter((t) => /^\p{Lu}/u.test(t))
    return {
      key: input.key ?? base.key,
      regionName: input.regionName ?? base.regionName,
      regionScopeDescription: input.regionScopeDescription ?? input.regionName ?? base.regionScopeDescription,
      casualVoiceRule: input.casualVoiceRule ?? base.casualVoiceRule,
      allowedCaps: input.allowedCaps ?? new Set([...base.allowedCaps, ...regionTokens]),
      politicalPattern: input.politicalPattern ?? base.politicalPattern,
    }
  }

  const key = (typeof input === 'string' && input.trim()) ? input.trim() : defaultCatalogue
  let regionName = 'Tanah Papua'
  try {
    const loaded = catalogue(key)
    regionName = loaded.catalogue.literature?.scope || loaded.catalogue.name || regionName
  } catch {
    if (key !== defaultCatalogue) {
      regionName = key
        .split(/[-_]+/)
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(' ')
    }
  }

  if (key === 'tanah-papua') {
    return {
      key,
      regionName: 'Tanah Papua',
      regionScopeDescription: 'Tanah Papua (Papua, Papua Barat, Tengah, Pegunungan, Selatan, Barat Daya)',
      casualVoiceRule: TANAH_PAPUA_CASUAL_RULE,
      allowedCaps: new Set([...CORE_ALLOWED_CAPS, ...TANAH_PAPUA_CAPS]),
      politicalPattern: TANAH_PAPUA_POLITICAL,
    }
  }

  const regionTokens = regionName.split(/\s+/).filter((t) => /^\p{Lu}/u.test(t))
  return {
    key,
    regionName,
    regionScopeDescription: regionName,
    casualVoiceRule: GENERIC_CASUAL_RULE,
    allowedCaps: new Set([...CORE_ALLOWED_CAPS, ...regionTokens]),
    politicalPattern: GENERIC_POLITICAL,
  }
}
