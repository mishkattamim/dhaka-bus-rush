export type BusModelId = 'classic' | 'rainbow' | 'brtc' | 'vip' | 'mohila' | 'romjan'

export interface BusModelSpec {
  id: BusModelId
  name: string
  bn: string
  blurb: string
  /** Half the body length in metres; every model is 2.5 m wide. */
  halfL: number
  height: number
  wheelbase: number
  wheelRadius: number
  /** Distance of each axle from the middle of the bus. */
  axleZ: number
  /** Kerb-side door, measured from the middle of the bus (front is -z). */
  doorZ: number
  /** Height of the destination board above the windscreen. */
  boardY: number
  maxSpeed: number
  accel: number
  /** Damage multiplier: lower is tougher. */
  armor: number
  /** Colours for the menu card. */
  swatch: [string, string, string]
  /** Company name painted on the board at the back of the bus. */
  rearName: string
  /** Board text colour on the board background. */
  rearColors: { text: string; board: string; edge: string }
  /** Height of the rear name board, just above the back window. */
  rearY: number
}

export const BUS_MODELS: BusModelSpec[] = [
  {
    id: 'classic',
    name: 'Akash',
    bn: 'আকাশ',
    blurb: 'The dented red Akash local with luggage on the roof. Balanced all-rounder.',
    halfL: 5,
    height: 3.1,
    wheelbase: 6.6,
    wheelRadius: 0.55,
    axleZ: 3.3,
    doorZ: -3.95,
    boardY: 2.68,
    maxSpeed: 26,
    accel: 8.5,
    armor: 1,
    swatch: ['#c8102e', '#f6b21b', '#0b6e4f'],
    rearName: 'আকাশ',
    rearColors: { text: '#7fd3ff', board: '#13202b', edge: '#f6b21b' },
    rearY: 2.78,
  },
  {
    id: 'rainbow',
    name: 'Modhumati',
    bn: 'মধুমতি',
    blurb: 'Short, flame-painted Modhumati minibus. Quick and nimble, but crumples easily.',
    halfL: 4,
    height: 2.85,
    wheelbase: 5.2,
    wheelRadius: 0.48,
    axleZ: 2.6,
    doorZ: -3.05,
    boardY: 2.6,
    maxSpeed: 28,
    accel: 9.8,
    armor: 1.2,
    swatch: ['#3fae49', '#e8432c', '#f6b21b'],
    rearName: 'মধুমতি',
    rearColors: { text: '#ffd23f', board: '#1f5f2a', edge: '#e8432c' },
    rearY: 2.62,
  },
  {
    id: 'brtc',
    name: 'BRTC Double Decker',
    bn: 'বিআরটিসি দোতলা',
    blurb: 'The red government double decker. Slow to get going, built like a tank.',
    halfL: 5,
    height: 4.35,
    wheelbase: 6.2,
    wheelRadius: 0.55,
    axleZ: 3.1,
    doorZ: -3.95,
    boardY: 2.4,
    maxSpeed: 23,
    accel: 7,
    armor: 0.65,
    swatch: ['#c62a33', '#1d6b45', '#f4f1ea'],
    rearName: 'BRTC',
    rearColors: { text: '#ffffff', board: '#8f1a22', edge: '#1d6b45' },
    rearY: 2.42,
  },
  {
    id: 'vip',
    name: 'Victor Classic',
    bn: 'ভিক্টর ক্লাসিক',
    blurb: 'Faded pink Victor Classic sitting service with tinted windows. Steady and comfortable.',
    halfL: 4.75,
    height: 3.1,
    wheelbase: 6.2,
    wheelRadius: 0.52,
    axleZ: 3.1,
    doorZ: -3.7,
    boardY: 2.62,
    maxSpeed: 26,
    accel: 8.8,
    armor: 0.9,
    swatch: ['#d8679e', '#2b4a9e', '#f4f1ea'],
    rearName: 'ভিক্টর ক্লাসিক',
    rearColors: { text: '#ffffff', board: '#2b4a9e', edge: '#ecb3cf' },
    rearY: 2.64,
  },
  {
    id: 'mohila', name: 'Pink Mohilla', bn: 'মহিলা দোতলা',
    blurb: 'Pink BRTC double decker with twin green stripes. Heavy, steady and tough.',
    halfL: 5, height: 4.35, wheelbase: 6.2, wheelRadius: .55, axleZ: 3.1,
    doorZ: -3.95, boardY: 2.42, maxSpeed: 24, accel: 7.2, armor: .68,
    swatch: ['#f584b7','#328364','#fee5ec'], rearName: 'BRTC',
    rearColors: { text:'#ffffff', board:'#b53670', edge:'#f9adcf' }, rearY:2.42,
  },
  {
    id:'romjan', name:'রমজান', bn:'পরিবহন',
    blurb:'Cream coach with green waves, a red skirt and quick pickup.',
    halfL:4.9, height:3.13, wheelbase:6.4, wheelRadius:.53, axleZ:3.2,
    doorZ:-3.9, boardY:2.71, maxSpeed:27, accel:9.1, armor:.94,
    swatch:['#edd79b','#126043','#bd312e'], rearName:'রমজান',
    rearColors:{text:'#ffffff',board:'#144d3a',edge:'#fff2c9'},rearY:2.72,
  },
]

export const getBusModel = (id: BusModelId) => BUS_MODELS.find((m) => m.id === id) ?? BUS_MODELS[0]
