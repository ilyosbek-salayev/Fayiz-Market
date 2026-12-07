// One synthetic order for an owner-authorized test device signed into STAGING.
// No production override, credentials, real payments, or provider keys.
const API = 'https://fayz-market-api-staging.ilyosbeksalayev240.workers.dev';
const productResponse = await fetch(API + '/products/synthetic-fcm-item');
const product = (await productResponse.json()).product;
if (!productResponse.ok || !product?.id) throw new Error('Staging synthetic product unavailable');
const response = await fetch(API + '/orders', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ customerName: 'A17 QA', phone: '+998900000124', address: 'Synthetic staging acceptance only', note: 'Owner-authorized FCM test', items: [{ productId: product.id, quantity: 1 }] }),
});
const data = await response.json();
if (!response.ok) throw new Error('Staging order HTTP ' + response.status);
console.log('Staging synthetic order:', data.order.orderNumber);
