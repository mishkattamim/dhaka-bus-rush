/** Each carriageway runs from the median edge out to the kerb. */
export const ROAD_HALF_WIDTH = 15.2
/** Raised concrete road divider down the centre, Dhaka style. */
export const MEDIAN_HALF_WIDTH = 0.9
/** How far everything beside the road moved outwards when the road was widened. */
export const ROADSIDE_SHIFT = ROAD_HALF_WIDTH - 8

export const BUS_HALF_WIDTH = 1.25
export const BUS_HALF_LENGTH = 5
export const BUS_WHEELBASE = 6.6
export const BUS_MIN_X = -ROAD_HALF_WIDTH + BUS_HALF_WIDTH + 0.15
export const BUS_MAX_X = -MEDIAN_HALF_WIDTH - BUS_HALF_WIDTH - 0.1
export const BUS_MAX_SPEED = 26

/**
 * Bangladesh drives on the left: our lanes are on the -x side, oncoming on +x.
 * Four 3.5 m lanes per carriageway, like the big arterial roads (Airport Road, Pragati Sarani).
 */
export const SAME_DIR_LANES = [-2.8, -6.3, -9.8, -13.3]
export const ONCOMING_LANES = [2.8, 6.3, 9.8, 13.3]
/** Painted dashed lines between the lanes, measured from the centre of the road. */
export const LANE_LINES = [4.55, 8.05, 11.55]
export const KERB_LANE_X = -13.3
export const BUS_START_X = -6.3

/** Bus door is on the left (kerb) side near the front, for a 10 m bus. */
export const DOOR_OFFSET = { x: -1.6, z: -3.95 }

export const START_TIME = 90
export const FARE = 20
export const TIME_PER_PASSENGER = 3
export const NEAR_MISS_REWARD = 5
export const PEDESTRIAN_PENALTY = 30

/** Seconds of driving between U-turn openings in the divider. */
export const UTURN_INTERVAL = 50
/** Impact speed (m/s) that throws a biker or rickshaw puller off, and the speed that kills them. */
export const RIDER_FALL_SPEED = 4.5
export const RIDER_FATAL_SPEED = 13
export const RIDER_FALL_PENALTY = 25
export const RIDER_KILL_PENALTY = 150
/** Running a pedestrian down at this speed (m/s) or faster kills them. */
export const PED_FATAL_SPEED = 10
export const PED_KILL_PENALTY = 150
/** Kills (pedestrians, rickshaw pullers or bikers) before the police come after you. */
export const KILLS_FOR_CHASE = 3

export const normalizeAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

export const STOPS = [
  { en: 'Farmgate', bn: 'ফার্মগেট' },
  { en: 'Shahbag', bn: 'শাহবাগ' },
  { en: 'Motijheel', bn: 'মতিঝিল' },
  { en: 'Gulistan', bn: 'গুলিস্তান' },
  { en: 'Mohakhali', bn: 'মহাখালী' },
  { en: 'Banani', bn: 'বনানী' },
  { en: 'Mirpur 10', bn: 'মিরপুর ১০' },
  { en: 'Karwan Bazar', bn: 'কারওয়ান বাজার' },
  { en: 'Science Lab', bn: 'সায়েন্স ল্যাব' },
  { en: 'Jatrabari', bn: 'যাত্রাবাড়ী' },
  { en: 'Dhanmondi 27', bn: 'ধানমন্ডি ২৭' },
  { en: 'Uttara', bn: 'উত্তরা' },
] as const

export type StopName = (typeof STOPS)[number]

export const rand = (min: number, max: number) => min + Math.random() * (max - min)
export const randInt = (min: number, max: number) => Math.floor(rand(min, max + 1))
export const pick = <T,>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)]
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))
export const damp = (current: number, target: number, rate: number, dt: number) =>
  current + (target - current) * (1 - Math.exp(-rate * dt))
