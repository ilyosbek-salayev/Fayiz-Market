// Signed-in sessions read account-scoped data. A legacy profile alone is not a confirmed drop-off.
export const customerKey = (id, key) => `customer:${id}:${key}`;

export function customerSession({ id, token, name, phone }, address = 'Toshkent, Chilonzor 9-mavze, 12-uy') {
  if (!id || !token) throw new Error('Missing registered QA customer');
  const saved = { id: 'qa', text: address, details: '', source: 'text', confirmed: true, at: Date.now() };
  return {
    fayz_customer_token: token,
    [customerKey(id, 'fayz_profile')]: JSON.stringify({ customerName: name, phone, address }),
    [customerKey(id, 'fayz_addresses_v1')]: JSON.stringify({ list: [saved], currentId: saved.id }),
  };
}
