import { formatINR, formatINRCompact } from 'shared';

describe('INR formatting (FR-33)', () => {
  it('groups in the Indian lakh/crore style with two decimals', () => {
    expect(formatINR(208323.4)).toBe('₹2,08,323.40');
    expect(formatINR(10000000)).toBe('₹1,00,00,000.00');
  });

  it('renders a compact lakh/crore form', () => {
    expect(formatINRCompact(208323.4)).toBe('₹2.08 L');
    expect(formatINRCompact(12500000)).toBe('₹1.25 Cr');
    expect(formatINRCompact(4200)).toBe('₹4,200.00');
  });
});
