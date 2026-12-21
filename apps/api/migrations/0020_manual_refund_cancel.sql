-- INV-001. Replace only the manual ledger guard from 0003. A refund never moves
-- stock. The existing cancellation triggers (0009, 0014) still own the release.
DROP TRIGGER paid_order_cancel_check;
CREATE TRIGGER paid_order_cancel_check BEFORE UPDATE OF status ON orders
WHEN NEW.status='cancelled' AND OLD.status!='cancelled'
  AND EXISTS (SELECT 1 FROM payments WHERE order_id=OLD.id)
BEGIN
  -- Fail closed on incomplete evidence. The owner refund records its event
  -- together with the refunded status. A partial return is a separate flow.
  SELECT CASE WHEN
    OLD.status IN ('new','confirmed','preparing')
    AND OLD.payment_status='refunded' AND NEW.payment_status='refunded'
    AND OLD.payment_method IN ('cash','card_terminal','bank_transfer')
    AND OLD.paid_at IS NOT NULL AND OLD.delivery_fee_pending=0
    AND (SELECT SUM(amount) FROM payments WHERE order_id=OLD.id)=OLD.total
    AND NOT EXISTS (SELECT 1 FROM payments WHERE order_id=OLD.id AND method NOT IN ('cash','card_terminal','bank_transfer'))
    AND NOT EXISTS (SELECT 1 FROM payment_transactions WHERE order_id=OLD.id)
    AND NOT EXISTS (SELECT 1 FROM order_returns WHERE order_id=OLD.id)
    AND (SELECT COUNT(*)=1 AND MAX(actor_type='admin' AND actor_id IS NOT NULL)
         FROM order_events WHERE order_id=OLD.id AND event='payment_refunded')
    AND EXISTS (SELECT 1 FROM stock_reservations WHERE order_id=OLD.id AND state='active')
    AND NOT EXISTS (SELECT 1 FROM deliveries WHERE order_id=OLD.id
      AND (status NOT IN ('assigned','accepted','declined','cancelled') OR picked_up_at IS NOT NULL OR handed_over_at IS NOT NULL))
  THEN NULL ELSE RAISE(ABORT, 'PAID_ORDER') END;
END;
