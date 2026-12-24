import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
const src = readFileSync('client/src/pages/VirtualStore.tsx', 'utf8');
describe('hidden save + price unit format', () => {
  it('keeps hidden toggle out of merchant management and saves other detail fields separately', () => {
    const early = src.indexOf('價錢單位／詳情欄獨立儲存');
    const main = src.indexOf('await updateItemMutation.mutateAsync');
    expect(early).toBeGreaterThan(0);
    expect(main).toBeGreaterThan(early);
    expect(src.match(/updateDetails11EditMut\.mutateAsync/g)).toHaveLength(1);
    expect(src).not.toContain('data-item-normal');
    expect(src).not.toContain('data-item-hidden');
    expect(src).toContain('data-testid="detail-item-visibility-toggle"');
  });
  it('detail price uses $2380/單張 format without 價錢單位 label', () => {
    expect(src).toContain('`$${item.price}`');
    expect(src).not.toContain('價錢單位：{priceUnitLabel');
    expect(src).toContain('/{priceUnitLabel((item as any).priceUnit)}');
  });
  it('merchant unit menu sits beside selling price inputs, not the label row', () => {
    expect(src).not.toContain('貨品售價（HKD）</p><span');
    const fixed = src.indexOf('value={priceStr}');
    const menuAfterFixed = src.indexOf('<PriceUnitMenu value={priceUnitEdit}', fixed);
    expect(menuAfterFixed).toBeGreaterThan(fixed);
    expect(menuAfterFixed - fixed).toBeLessThan(1200);
  });
  it('guest visibility filter hides test/hidden items', () => {
    expect(src).toContain('canManageShop || !isTestItem');
  });
});
