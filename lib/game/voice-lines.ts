import type { VehicleKind } from './traffic'

/** Short exclamations that open many lines. */
const CLIPS = {
  aste: { bn: 'আস্তে!', roman: 'Aste!' },
  police: { bn: 'পুলিশ!', roman: 'Police!' },
  bhai: { bn: 'ভাই!', roman: 'Bhai!' },
  shabdhan: { bn: 'সাবধান!', roman: 'Shabdhan!' },
  bachao: { bn: 'বাঁচাও!', roman: 'Bachao!' },
  chor: { bn: 'চোর!', roman: 'Chor!' },
  thamun: { bn: 'থামুন!', roman: 'Thamun!' },
  tham: { bn: 'থাম!', roman: 'Tham!' },
  dhor: { bn: 'ধর!', roman: 'Dhor!' },
  mama: { bn: 'মামা!', roman: 'Mama!' },
  allah: { bn: 'আল্লাহ!', roman: 'Allah!' },
  ostad: { bn: 'ওস্তাদ!', roman: 'Ostad!' },
  pala: { bn: 'পালা!', roman: 'Pala!' },
  hay: { bn: 'হায়!', roman: 'Hay!' },
  uthun: { bn: 'উঠুন!', roman: 'Uthun!' },
  rickshaw: { bn: 'রিকশা!', roman: 'Rickshaw!' },
  taka: { bn: 'টাকা!', roman: 'Taka!' },
  are: { bn: 'আরে!', roman: 'Are!' },
  dara: { bn: 'দাঁড়া!', roman: 'Dara!' },
} as const

type ClipKey = keyof typeof CLIPS

export interface VoiceLine {
  /** Bangla line shown in the speech bubble and the toast, and spoken by a Bangla voice. */
  bn: string
  /** Romanised Bangla, spoken when the device has no Bangla voice. */
  roman: string
}

function line(lead: ClipKey | null, bn: string, roman: string): VoiceLine {
  if (!lead) return { bn, roman }
  return { bn: `${CLIPS[lead].bn} ${bn}`, roman: `${CLIPS[lead].roman} ${roman}` }
}

/** Voice character: pitch and rate for the speech synth (and playback rate of the recording). */
export interface Character {
  pitch: number
  rate: number
}

export const CHARACTERS = {
  rickshawala: { pitch: 1.25, rate: 1.25 },
  cngDriver: { pitch: 0.85, rate: 1.3 },
  carOwner: { pitch: 1.45, rate: 1.15 },
  biker: { pitch: 1.1, rate: 1.45 },
  busDriver: { pitch: 0.7, rate: 1.1 },
  uncle: { pitch: 0.8, rate: 1.05 },
  aunty: { pitch: 1.7, rate: 1.25 },
  student: { pitch: 1.3, rate: 1.4 },
  conductor: { pitch: 1.05, rate: 1.5 },
  police: { pitch: 0.75, rate: 1.2 },
} satisfies Record<string, Character>

export const VEHICLE_VOICES: Record<VehicleKind, { who: Character; lines: VoiceLine[] }> = {
  rickshaw: {
    who: CHARACTERS.rickshawala,
    lines: [
      line('mama', 'চোখ কি পকেটে রাখসেন?', 'Chokh ki pokete rakhsen?'),
      line('aste', 'রিকশায় নতুন রং করসি!', 'Rickshaw e notun rong korsi!'),
      line('mama', 'ভাড়া কি আপনি দিবেন?', 'Bhara ki apni diben?'),
    ],
  },
  cng: {
    who: CHARACTERS.cngDriver,
    lines: [
      line('are', 'লাইসেন্স কি কিনসেন নাকি?', 'License ki kinsen naki?'),
      line('dara', 'মিটারে যামু না, কিন্তু আপনারে ছাড়ুম না!', 'Meter e jamu na, kintu apnare charum na!'),
    ],
  },
  car: {
    who: CHARACTERS.carOwner,
    lines: [
      line('are', 'গাড়ির দাম জানেন? আব্বুরে ফোন দিতাসি!', 'Garir dam janen? Abbure phone ditasi!'),
      line('hay', 'স্যার রাগ করবে! স্যার খুব রাগ করবে!', 'Sir rag korbe! Sir khub rag korbe!'),
    ],
  },
  bike: {
    who: CHARACTERS.biker,
    lines: [
      line('bhai', 'ভাই ভাই! আমি তো শেষ!', 'Bhai bhai! Ami to shesh!'),
      line('bhai', 'হেলমেট না থাকলে আজকে খবর ছিল!', 'Helmet na thakle ajke khobor chilo!'),
      line('are', 'ফুড ডেলিভারি লেট হইলে আপনে দিবেন!', 'Food delivery late hoile apne diben!'),
    ],
  },
  bus: {
    who: CHARACTERS.busDriver,
    lines: [
      line('ostad', 'বাস চালান না ট্যাংক?', 'Bus chalan na tank?'),
      line('are', 'আবার রেস দিবি? আয়!', 'Abar race dibi? Ay!'),
    ],
  },
  police: {
    who: CHARACTERS.police,
    lines: [
      line('police', 'পুলিশের গাড়িতে মারলেন? নামেন!', 'Policer garite marlen? Namen!'),
      line('thamun', 'কাগজপত্র দেখান! লাইসেন্স কই?', 'Kagojpotro dekhan! License koi?'),
    ],
  },
}

const PED_WHO = [CHARACTERS.uncle, CHARACTERS.aunty, CHARACTERS.student]

export const PED_HIT_LINES: VoiceLine[] = [
  line('allah', 'মাইরা ফালাইলো!', 'Maira falailo!'),
  line('hay', 'আমার জুতা! আমার জুতা কই গেল?', 'Amar juta! Amar juta koi gelo?'),
  line('are', 'এই ড্রাইভার! চোখ নাই তোর?', 'Ei driver! Chokh nai tor?'),
  line('police', 'মামলা করুম! সোজা থানায় যামু!', 'Mamla korum! Shoja thanay jamu!'),
]

export const PED_BUMP_LINES: VoiceLine[] = [
  line('aste', 'ধাক্কা দেন ক্যান? লাইন ধরেন!', 'Dhakka den ken? Line dhoren!'),
  line('aste', 'ভাই, পেটে চা আছে!', 'Bhai, pete cha ache!'),
  line('are', 'বাস দিয়া গুতা দেস?', 'Bus diya guta des?'),
]

export const PED_NEAR_MISS_LINES: VoiceLine[] = [
  line('shabdhan', 'দেখে চালান!', 'Dekhe chalan!'),
  line('thamun', 'মানুষ মারবেন নাকি?', 'Manush marben naki?'),
  line('are', 'জেব্রা ক্রসিং কই? এইটাই জেব্রা ক্রসিং!', 'Zebra crossing koi? Eitai zebra crossing!'),
]

export const pedVoice = () => PED_WHO[Math.floor(Math.random() * PED_WHO.length)]

export function conductorCall(stopBn: string, stopRoman: string): VoiceLine {
  return line('uthun', `${stopBn}! ${stopBn}! উঠেন উঠেন, খালি গাড়ি!`, `${stopRoman}! ${stopRoman}! Uthen uthen, khali gari!`)
}

export const RIDER_FALL_LINES: Record<'rickshaw' | 'bike', VoiceLine[]> = {
  rickshaw: [
    line('dara', 'আমার রিকশা! দাঁড়া তুই!', 'Amar rickshaw! Dara tui!'),
    line('tham', 'থাম! ধর ওই বাসরে!', 'Tham! Dhor oi bus re!'),
  ],
  bike: [
    line('bhai', 'আমার বাইক! ক্ষতিপূরণ দে!', 'Amar bike! Khotipuron de!'),
    line('pala', 'পালাস কই? আজকে তোর খবর আছে!', 'Palash koi? Ajke tor khobor ache!'),
  ],
}

export const RIDER_KILLED_LINES: VoiceLine[] = [
  line('hay', 'হায় আল্লাহ! মানুষটা মইরা গেল!', 'Hay Allah! Manushta moira gelo!'),
  line('dhor', 'ড্রাইভাররে ধর! পুলিশ ডাকো!', 'Driver re dhor! Police dako!'),
  line('bachao', 'কেউ বাঁচাও! অ্যাম্বুলেন্স ডাকো!', 'Keu bachao! Ambulance dako!'),
]

export const RIDER_BANG_LINES: VoiceLine[] = [
  line('tham', 'নাম! নাম বাস থেকে!', 'Nam! Nam bus theke!'),
  line('taka', 'টাকা দে! মেরামতের টাকা দে!', 'Taka de! Meramoter taka de!'),
]

export const NPC_HORN_LINES: VoiceLine[] = [
  line('are', 'ওই বাস! রাস্তা কি তোর বাপের?', 'Oi bus! Rasta ki tor baper?'),
  line('bhai', 'সাইড দেন! সাইড!', 'Side den! Side!'),
  line('are', 'গাড়ি টানেন! জ্যাম লাগাইসেন!', 'Gari tanen! Jam lagaisen!'),
]

export const WRONG_WAY_LINE = line('ostad', 'উল্টা রাস্তা! সাবধান!', 'Ulta rasta! Shabdhan!')

export const UTURN_LINE = line('ostad', 'সামনে ইউটার্ন! ডানে ঘুরান!', 'Shamne U-turn! Dane ghuran!')

export const HARD_BRAKE_LINE = line('aste', 'ব্রেক করেন! মাথা ফাটসে!', 'Brake koren! Matha fatse!')

export const CONDUCTOR_CRASH: VoiceLine[] = [
  line('ostad', 'আস্তে! বডিতে লাগসে!', 'Aste! Bodite lagse!'),
  line('ostad', 'বাম পাশে চাপান!', 'Bam pashe chapan!'),
]

/** Police on the loudspeaker while chasing the bus. */
export const POLICE_CHASE_LINES: VoiceLine[] = [
  line('thamun', 'বাস সাইড করেন! এখনই!', 'Bus side koren! Ekhoni!'),
  line('police', 'গাড়ি থামান! পালাইয়া লাভ নাই!', 'Gari thaman! Palaiya labh nai!'),
  line('dhor', 'ধর ওই বাসরে! ছাড়বি না!', 'Dhor oi bus re! Charbi na!'),
  line('chor', 'মানুষ মাইরা পালাস? থাম!', 'Manush maira palash? Tham!'),
  line('tham', 'থাম কইলাম! গুলি করুম!', 'Tham koilam! Guli korum!'),
]

export const CHASE_START_LINE = line('police', 'ওস্তাদ, পুলিশ আসতেছে! টানেন!', 'Ostad, police ashteche! Tanen!')
export const CHASE_ESCAPED_LINE = line('ostad', 'বাঁচলাম! পুলিশ পিছে পইড়া গেছে!', 'Bachlam! Police piche poira geche!')
export const CHASE_CAUGHT_LINE = line('dhor', 'ধরা খাইছেন! নামেন গাড়ি থেকে!', 'Dhora khaichen! Namen gari theke!')
