// Fixture for the fields the intranet calculates after the operator enters a total and selects a card.
// The pilot uses a standard taxable example and one designated tax-exempt example business.
export function prepareDemoRow(input, profile) {
  const exempt = input.business === '0000000000';
  const vat = exempt ? 0 : Math.round(input.total / 11);
  return {
    id:input.id, owner:profile.owner, date:input.date, business:input.business, merchant:input.merchant,
    category:input.category, total:input.total, usage:'법인('+profile.last+')',
    last:profile.last, net:input.total-vat, vat
  };
}
