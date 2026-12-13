import { t } from './i18n';
// Customer-facing order stages (combined order + courier status, computed by the API).
export const stageNames: Record<string, string> = {
  pending: t('Qabul qilindi'), confirmed: t('Tasdiqlandi'), assigned: t('Kuryer tayinlandi'), courier_accepted: t('Kuryer qabul qildi'),
  picked_up: t('Kuryerda'), on_the_way: t('Yoʻlda'), arrived: t('Kuryer yetib keldi'), delivered_pending_confirmation: t('Tasdiqlang'),
  disputed: t('Koʻrib chiqilmoqda'), delivered: t('Yetkazildi'), cancelled: t('Bekor qilindi'),
};
export const stageBadge: Record<string, string> = {
  pending: 'new', confirmed: 'confirmed', assigned: 'preparing', courier_accepted: 'preparing', picked_up: 'shipped', on_the_way: 'shipped',
  arrived: 'shipped', delivered_pending_confirmation: 'confirmed', disputed: 'cancelled', delivered: 'delivered', cancelled: 'cancelled',
};
/** Ordered steps for the progress timeline. */
export const stageSteps: [string, string][] = [
  ['pending', t('Buyurtma qabul qilindi')], ['confirmed', t('Doʻkon tasdiqladi')], ['courier_accepted', t('Kuryer qabul qildi')],
  ['picked_up', t('Buyurtma kuryerda')], ['on_the_way', t('Yoʻlda')], ['arrived', t('Kuryer yetib keldi')], ['delivered', t('Qabul qilindi')],
];
export function stageIndex(stage: string): number {
  const order = ['pending', 'confirmed', 'assigned', 'courier_accepted', 'picked_up', 'on_the_way', 'arrived', 'delivered_pending_confirmation', 'delivered'];
  const i = order.indexOf(stage === 'disputed' ? 'delivered_pending_confirmation' : stage);
  // Map onto stageSteps (assigned shares the "confirmed" step; pending confirmation shares "arrived").
  return [0, 1, 1, 2, 3, 4, 5, 5, 6][Math.max(0, i)];
}
export const deliveryNames: Record<string, string> = {
  assigned: t('Tayinlandi'), accepted: t('Qabul qildi'), declined: t('Rad etdi'), picked_up: t('Olib ketdi'), on_the_way: t('Yoʻlda'), arrived: t('Yetib keldi'),
  handed_over: t('Topshirdi'), confirmed: t('Mijoz tasdiqladi'), disputed: t('Eʼtiroz'), resolved: t('Admin hal qildi'), cancelled: t('Bekor qilindi'),
};
export function agoText(seconds: number): string {
  if (seconds < 60) return t('hozirgina');
  if (seconds < 3600) return t('{0} daqiqa oldin', Math.floor(seconds / 60));
  return t('{0} soat oldin', Math.floor(seconds / 3600));
}
