/**
 * Demo scheme reference data — the ~10 schemes present in the demo portfolio and
 * corpus. Codes are AMFI-style; aliases carry statement naming variants the
 * normaliser fuzzy-matches against (PRD §11.1, §13.1).
 */
export interface SeedScheme {
  schemeCode: string;
  name: string;
  amc: string;
  category: string;
  subCategory: string | null;
  marketCap: string | null;
  isin: string | null;
  aliases: string[];
}

export const SEED_SCHEMES: SeedScheme[] = [
  {
    schemeCode: '118955',
    name: 'HDFC Flexi Cap Fund - Growth',
    amc: 'HDFC Mutual Fund',
    category: 'equity',
    subCategory: 'flexicap',
    marketCap: 'multi',
    isin: 'INF179K01608',
    aliases: ['HDFC Flexi Cap Fund', 'HDFC Flexicap Fund', 'HDFC Equity Fund'],
  },
  {
    schemeCode: '122639',
    name: 'Parag Parikh Flexi Cap Fund - Direct Growth',
    amc: 'PPFAS Mutual Fund',
    category: 'equity',
    subCategory: 'flexicap',
    marketCap: 'multi',
    isin: 'INF879O01027',
    aliases: ['Parag Parikh Flexi Cap Fund', 'PPFAS Flexi Cap', 'Parag Parikh Long Term Equity'],
  },
  {
    schemeCode: '120503',
    name: 'Axis ELSS Tax Saver Fund - Growth',
    amc: 'Axis Mutual Fund',
    category: 'equity',
    subCategory: 'ELSS',
    marketCap: 'multi',
    isin: 'INF846K01131',
    aliases: ['Axis Long Term Equity Fund', 'Axis ELSS Tax Saver Fund', 'Axis ELSS'],
  },
  {
    schemeCode: '118778',
    name: 'Nippon India Small Cap Fund - Growth',
    amc: 'Nippon India Mutual Fund',
    category: 'equity',
    subCategory: 'smallcap',
    marketCap: 'small',
    isin: 'INF204KB14I2',
    aliases: ['Nippon India Small Cap Fund', 'Reliance Small Cap Fund'],
  },
  {
    schemeCode: '125497',
    name: 'SBI Small Cap Fund - Growth',
    amc: 'SBI Mutual Fund',
    category: 'equity',
    subCategory: 'smallcap',
    marketCap: 'small',
    isin: 'INF200K01180',
    aliases: ['SBI Small Cap Fund', 'SBI Small & Midcap Fund'],
  },
  {
    schemeCode: '118825',
    name: 'Mirae Asset Large Cap Fund - Growth',
    amc: 'Mirae Asset Mutual Fund',
    category: 'equity',
    subCategory: 'largecap',
    marketCap: 'large',
    isin: 'INF769K01AX2',
    aliases: ['Mirae Asset Large Cap Fund', 'Mirae Asset India Equity Fund'],
  },
  {
    schemeCode: '120586',
    name: 'ICICI Prudential Bluechip Fund - Growth',
    amc: 'ICICI Prudential Mutual Fund',
    category: 'equity',
    subCategory: 'largecap',
    marketCap: 'large',
    isin: 'INF109K01Z48',
    aliases: ['ICICI Prudential Bluechip Fund', 'ICICI Pru Bluechip'],
  },
  {
    schemeCode: '112090',
    name: 'Kotak Emerging Equity Fund - Growth',
    amc: 'Kotak Mahindra Mutual Fund',
    category: 'equity',
    subCategory: 'midcap',
    marketCap: 'mid',
    isin: 'INF174K01336',
    aliases: ['Kotak Emerging Equity Fund', 'Kotak Emerging Equity Scheme'],
  },
  {
    schemeCode: '119063',
    name: 'HDFC Corporate Bond Fund - Growth',
    amc: 'HDFC Mutual Fund',
    category: 'debt',
    subCategory: 'corporate_bond',
    marketCap: null,
    isin: 'INF179K01BE2',
    aliases: ['HDFC Corporate Bond Fund', 'HDFC Corporate Debt Opportunities'],
  },
  {
    schemeCode: '120716',
    name: 'UTI Nifty 50 Index Fund - Growth',
    amc: 'UTI Mutual Fund',
    category: 'equity',
    subCategory: 'index',
    marketCap: 'large',
    isin: 'INF789F1AUD9',
    aliases: ['UTI Nifty 50 Index Fund', 'UTI Nifty Index Fund'],
  },
];
