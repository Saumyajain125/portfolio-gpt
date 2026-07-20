/**
 * Synthetic factsheet content for the demo schemes. These stand in for the
 * public SIDs / factsheets the PRD's corpus would hold (§13.1); values are
 * realistic but fabricated, so the demo and eval are deterministic and free of
 * any copyright concern. `source_url` points at the real fund page for provenance.
 */
export interface CorpusFact {
  docId: string;
  schemeCode: string;
  title: string;
  sourceUrl: string;
  amc: string;
  fundName: string;
  categoryLine: string;
  benchmark: string;
  terRegular: string;
  terDirect: string;
  manager: string;
  objective: string;
  extra?: string;
}

export const CORPUS_FACTS: CorpusFact[] = [
  {
    docId: 'factsheet-hdfc-flexicap',
    schemeCode: '118955',
    title: 'HDFC Flexi Cap Fund — Factsheet',
    sourceUrl: 'https://www.hdfcfund.com/our-products/equity/hdfc-flexi-cap-fund',
    amc: 'HDFC Mutual Fund',
    fundName: 'HDFC Flexi Cap Fund',
    categoryLine: 'an open-ended dynamic equity scheme investing across large-cap, mid-cap and small-cap stocks',
    benchmark: 'NIFTY 500 Total Returns Index (TRI)',
    terRegular: '1.48%',
    terDirect: '0.77%',
    manager: 'Roshi Jain',
    objective: 'generate long-term capital appreciation by investing in a diversified portfolio of equity and equity-related instruments across market capitalisations',
  },
  {
    docId: 'factsheet-ppfas-flexicap',
    schemeCode: '122639',
    title: 'Parag Parikh Flexi Cap Fund — Factsheet',
    sourceUrl: 'https://amc.ppfas.com/schemes/parag-parikh-flexi-cap-fund/',
    amc: 'PPFAS Mutual Fund',
    fundName: 'Parag Parikh Flexi Cap Fund',
    categoryLine: 'an open-ended dynamic equity scheme that may invest up to 35% of assets in overseas equities',
    benchmark: 'NIFTY 500 Total Returns Index (TRI)',
    terRegular: '1.33%',
    terDirect: '0.63%',
    manager: 'Rajeev Thakkar',
    objective: 'seek long-term capital appreciation from an actively managed, value-oriented portfolio of Indian and foreign equity securities',
    extra: 'The scheme follows a value-investing philosophy and may hold meaningful cash when valuations are stretched.',
  },
  {
    docId: 'factsheet-axis-elss',
    schemeCode: '120503',
    title: 'Axis ELSS Tax Saver Fund — Factsheet',
    sourceUrl: 'https://www.axismf.com/mutual-funds/equity-funds/axis-elss-tax-saver-fund',
    amc: 'Axis Mutual Fund',
    fundName: 'Axis ELSS Tax Saver Fund',
    categoryLine: 'an open-ended equity-linked savings scheme (ELSS) with a statutory 3-year lock-in and tax benefit under Section 80C',
    benchmark: 'NIFTY 500 Total Returns Index (TRI)',
    terRegular: '1.55%',
    terDirect: '0.79%',
    manager: 'Shreyash Devalkar',
    objective: 'generate long-term capital appreciation from a diversified portfolio of predominantly equity and equity-related instruments while offering a tax deduction under Section 80C',
    extra: 'Each investment is locked in for three years from the date of allotment. Investments up to ₹1,50,000 per financial year qualify for deduction under Section 80C.',
  },
  {
    docId: 'factsheet-nippon-smallcap',
    schemeCode: '118778',
    title: 'Nippon India Small Cap Fund — Factsheet',
    sourceUrl: 'https://mf.nipponindiaim.com/funds/equity-funds/nippon-india-small-cap-fund',
    amc: 'Nippon India Mutual Fund',
    fundName: 'Nippon India Small Cap Fund',
    categoryLine: 'an open-ended equity scheme predominantly investing in small-cap stocks (beyond the top 250 by market capitalisation)',
    benchmark: 'NIFTY Smallcap 250 Total Returns Index (TRI)',
    terRegular: '1.55%',
    terDirect: '0.68%',
    manager: 'Samir Rachh',
    objective: 'generate long-term capital appreciation by investing predominantly in equity and equity-related instruments of small-cap companies',
    extra: 'Small-cap funds carry higher volatility and are suited to investors with a long horizon and higher risk appetite.',
  },
  {
    docId: 'factsheet-sbi-smallcap',
    schemeCode: '125497',
    title: 'SBI Small Cap Fund — Factsheet',
    sourceUrl: 'https://www.sbimf.com/en-us/equity-schemes/sbi-small-cap-fund',
    amc: 'SBI Mutual Fund',
    fundName: 'SBI Small Cap Fund',
    categoryLine: 'an open-ended equity scheme predominantly investing in small-cap stocks',
    benchmark: 'BSE 250 SmallCap Total Returns Index (TRI)',
    terRegular: '1.60%',
    terDirect: '0.68%',
    manager: 'R. Srinivasan',
    objective: 'provide investors with opportunities for long-term growth in capital by investing in a well-diversified basket of small-cap equity stocks',
  },
  {
    docId: 'factsheet-mirae-largecap',
    schemeCode: '118825',
    title: 'Mirae Asset Large Cap Fund — Factsheet',
    sourceUrl: 'https://www.miraeassetmf.co.in/mutual-fund-schemes/equity/mirae-asset-large-cap-fund',
    amc: 'Mirae Asset Mutual Fund',
    fundName: 'Mirae Asset Large Cap Fund',
    categoryLine: 'an open-ended equity scheme predominantly investing in large-cap stocks (top 100 by market capitalisation)',
    benchmark: 'NIFTY 100 Total Returns Index (TRI)',
    terRegular: '1.52%',
    terDirect: '0.54%',
    manager: 'Gaurav Misra',
    objective: 'generate long-term capital appreciation by investing predominantly in a diversified portfolio of large-cap companies',
  },
  {
    docId: 'factsheet-icici-bluechip',
    schemeCode: '120586',
    title: 'ICICI Prudential Bluechip Fund — Factsheet',
    sourceUrl: 'https://www.icicipruamc.com/mutual-fund/equity-funds/icici-prudential-bluechip-fund',
    amc: 'ICICI Prudential Mutual Fund',
    fundName: 'ICICI Prudential Bluechip Fund',
    categoryLine: 'an open-ended equity scheme predominantly investing in large-cap stocks',
    benchmark: 'NIFTY 100 Total Returns Index (TRI)',
    terRegular: '1.44%',
    terDirect: '0.86%',
    manager: 'Anish Tawakley',
    objective: 'generate long-term capital appreciation from a portfolio of equity and equity-related securities of large-cap companies',
  },
  {
    docId: 'factsheet-kotak-emerging',
    schemeCode: '112090',
    title: 'Kotak Emerging Equity Fund — Factsheet',
    sourceUrl: 'https://www.kotakmf.com/mutual-funds/equity-funds/kotak-emerging-equity-fund',
    amc: 'Kotak Mahindra Mutual Fund',
    fundName: 'Kotak Emerging Equity Fund',
    categoryLine: 'an open-ended equity scheme predominantly investing in mid-cap stocks',
    benchmark: 'NIFTY Midcap 150 Total Returns Index (TRI)',
    terRegular: '1.45%',
    terDirect: '0.38%',
    manager: 'Pankaj Tibrewal',
    objective: 'generate long-term capital appreciation from a portfolio of predominantly mid-cap equity and equity-related securities',
  },
  {
    docId: 'factsheet-hdfc-corpbond',
    schemeCode: '119063',
    title: 'HDFC Corporate Bond Fund — Factsheet',
    sourceUrl: 'https://www.hdfcfund.com/our-products/debt/hdfc-corporate-bond-fund',
    amc: 'HDFC Mutual Fund',
    fundName: 'HDFC Corporate Bond Fund',
    categoryLine: 'an open-ended debt scheme predominantly investing in AA+ and above rated corporate bonds',
    benchmark: 'NIFTY Corporate Bond Index B-III',
    terRegular: '0.60%',
    terDirect: '0.35%',
    manager: 'Anupam Joshi',
    objective: 'generate income and capital appreciation by investing predominantly in high-rated corporate debt instruments',
  },
  {
    docId: 'factsheet-uti-nifty50',
    schemeCode: '120716',
    title: 'UTI Nifty 50 Index Fund — Factsheet',
    sourceUrl: 'https://www.utimf.com/schemes/equity/uti-nifty-50-index-fund',
    amc: 'UTI Mutual Fund',
    fundName: 'UTI Nifty 50 Index Fund',
    categoryLine: 'an open-ended index scheme replicating the NIFTY 50 index',
    benchmark: 'NIFTY 50 Total Returns Index (TRI)',
    terRegular: '0.20%',
    terDirect: '0.18%',
    manager: 'Sharwan Kumar Goyal',
    objective: 'provide returns that, before expenses, closely correspond to the total returns of the NIFTY 50 index subject to tracking error',
    extra: 'Being a passive index fund, it aims to minimise tracking error rather than outperform the benchmark.',
  },
];

/** Render a factsheet into sectioned Markdown with page markers for citations. */
export function renderFactsheet(f: CorpusFact): string {
  return `<!-- page: 1 -->
# Fund Overview

${f.fundName} is ${f.categoryLine}. It is managed by ${f.amc}.

# Investment Objective

The scheme aims to ${f.objective}.

# Benchmark

${f.fundName} is benchmarked against the ${f.benchmark}.

<!-- page: 2 -->
# Expense Ratio

The total expense ratio (TER) of ${f.fundName} is ${f.terRegular} per annum for the regular plan and ${f.terDirect} per annum for the direct plan.

# Fund Manager

The scheme is managed by ${f.manager}.
${f.extra ? `\n# Additional Notes\n\n${f.extra}\n` : ''}`;
}
