import { media } from './media'

export type Phone = {
  model: string
  storage: string
  price: number
  series: string
  image: string
  video?: string
}

export const phones: Phone[] = [
  // S Series
  { model: 'Galaxy S8',            storage: '64GB',  price: 115000,  series: 'S Series',    image: media.products.s8 },
  { model: 'Galaxy S8+',           storage: '64GB',  price: 135000,  series: 'S Series',    image: media.products.s8Plus },
  { model: 'Galaxy S9',            storage: '64GB',  price: 130000,  series: 'S Series',    image: media.products.s9 },
  { model: 'Galaxy S9+',           storage: '64GB',  price: 155000,  series: 'S Series',    image: media.products.s9Plus },
  { model: 'Galaxy S10e',          storage: '128GB', price: 160000,  series: 'S Series',    image: media.products.s10e },
  { model: 'Galaxy S10',           storage: '128GB', price: 185000,  series: 'S Series',    image: media.products.s10 },
  { model: 'Galaxy S10 5G',        storage: '256GB', price: 195000,  series: 'S Series',    image: media.products.s10_5g },
  { model: 'Galaxy S10+',          storage: '128GB', price: 220000,  series: 'S Series',    image: media.products.s10Plus },
  { model: 'Galaxy S20 5G',        storage: '128GB', price: 200000,  series: 'S Series',    image: media.products.s20 },
  { model: 'Galaxy S20+ 5G',       storage: '256GB', price: 220000,  series: 'S Series',    image: media.products.s20Plus },
  { model: 'Galaxy S21 5G',        storage: '256GB', price: 235000,  series: 'S Series',    image: media.products.s21,     video: media.videos.s21Plus },
  { model: 'Galaxy S21+ 5G',       storage: '256GB', price: 245000,  series: 'S Series',    image: media.products.s21Plus, video: media.videos.s21Plus },
  { model: 'Galaxy S22 5G',        storage: '256GB', price: 285000,  series: 'S Series',    image: media.products.s22,     video: media.videos.s22 },
  { model: 'Galaxy S23',           storage: '256GB', price: 395000,  series: 'S Series',    image: media.products.s23 },
  { model: 'Galaxy S23+',          storage: '256GB', price: 450000,  series: 'S Series',    image: media.products.s23Plus, video: media.videos.s23Plus },
  { model: 'Galaxy S23+',          storage: '512GB', price: 465000,  series: 'S Series',    image: media.products.s23Plus, video: media.videos.s23Plus },
  { model: 'Galaxy S23 FE',        storage: '256GB', price: 330000,  series: 'FE Series',   image: media.products.s23FE },
  { model: 'Galaxy S24',           storage: '256GB', price: 510000,  series: 'S Series',    image: media.products.s24 },
  { model: 'Galaxy S24',           storage: '512GB', price: 525000,  series: 'S Series',    image: media.products.s24 },
  { model: 'Galaxy S24+',          storage: '256GB', price: 560000,  series: 'S Series',    image: media.products.s24Plus },
  { model: 'Galaxy S24+',          storage: '512GB', price: 580000,  series: 'S Series',    image: media.products.s24PlusAlt },
  { model: 'Galaxy S24 Ultra',     storage: '256GB', price: 780000,  series: 'S Series',    image: media.products.s24Ultra },
  { model: 'Galaxy S24 Ultra',     storage: '512GB', price: 800000,  series: 'S Series',    image: media.products.s24Ultra },
  { model: 'Galaxy S25 Ultra',     storage: '256GB', price: 910000,  series: 'S Series',    image: media.products.s25Ultra },
  // Note Series
  { model: 'Galaxy Note 8',        storage: '64GB',  price: 145000,  series: 'Note Series', image: media.products.note8 },
  { model: 'Galaxy Note 9',        storage: '256GB', price: 160000,  series: 'Note Series', image: media.products.note9 },
  { model: 'Galaxy Note 10',       storage: '256GB', price: 195000,  series: 'Note Series', image: media.products.note10 },
  { model: 'Galaxy Note 10+',      storage: '256GB', price: 250000,  series: 'Note Series', image: media.products.note10Plus },
  { model: 'Galaxy Note 20',       storage: '256GB', price: 210000,  series: 'Note Series', image: media.products.note20 },
  { model: 'Galaxy Note 20 Ultra', storage: '256GB', price: 335000,  series: 'Note Series', image: media.products.note20Ultra },
  // Z Fold Series
  { model: 'Galaxy Z Fold 3',      storage: '256GB', price: 410000,  series: 'Z Series',    image: media.products.fold3 },
  { model: 'Galaxy Z Fold 3',      storage: '512GB', price: 430000,  series: 'Z Series',    image: media.products.fold3 },
  { model: 'Galaxy Z Fold 4',      storage: '256GB', price: 485000,  series: 'Z Series',    image: media.products.fold4 },
  { model: 'Galaxy Z Fold 4',      storage: '512GB', price: 500000,  series: 'Z Series',    image: media.products.fold4 },
  { model: 'Galaxy Z Fold 4',      storage: '1TB',   price: 520000,  series: 'Z Series',    image: media.products.fold4 },
  { model: 'Galaxy Z Fold 5',      storage: '256GB', price: 600000,  series: 'Z Series',    image: media.products.fold5 },
  { model: 'Galaxy Z Fold 5',      storage: '512GB', price: 620000,  series: 'Z Series',    image: media.products.fold5 },
  { model: 'Galaxy Z Fold 6',      storage: '256GB', price: 820000,  series: 'Z Series',    image: media.products.fold6 },
  { model: 'Galaxy Z Fold 6',      storage: '512GB', price: 840000,  series: 'Z Series',    image: media.products.fold6 },
  { model: 'Galaxy Z Fold 7',      storage: '256GB', price: 1150000, series: 'Z Series',    image: media.products.fold7 },
  { model: 'Galaxy Z Fold 7',      storage: '512GB', price: 1180000, series: 'Z Series',    image: media.products.fold7 },
  // Z Flip Series
  { model: 'Galaxy Z Flip 5',      storage: '256GB', price: 350000,  series: 'Z Series',    image: media.products.flip5 },
  { model: 'Galaxy Z Flip 5',      storage: '512GB', price: 370000,  series: 'Z Series',    image: media.products.flip5 },
  // A Series
  { model: 'Galaxy A13',           storage: '128GB', price: 130000,  series: 'A Series',    image: media.products.a13 },
  { model: 'Galaxy A55',           storage: '128GB', price: 295000,  series: 'A Series',    image: media.products.a55 },
  { model: 'Galaxy A56',           storage: '128GB', price: 335000,  series: 'A Series',    image: media.products.a56 },
]

export function formatPrice(n: number) {
  return '₦' + n.toLocaleString('en-NG')
}
