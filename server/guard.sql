BEGIN;
SET LOCAL lock_timeout = '4s';
SET LOCAL statement_timeout = '10s';
CREATE TEMP TABLE scope ON COMMIT DROP AS
SELECT :'place'::bigint AS place, :'item'::bigint AS item, 'SIM-' || :'run' AS marker;
DO $$
BEGIN
 IF NOT EXISTS (
   SELECT 1 FROM scope s JOIN places p ON p.id=s.place
   JOIN menu_items m ON m.place_id=p.id AND m.id=s.item
   WHERE p.name LIKE '[SIM] %'
 ) THEN RAISE EXCEPTION 'Invalid simulation fixture'; END IF;
END $$;
SELECT :'action' = 'clean' AS cleanup \gset
\if :cleanup
CREATE TEMP TABLE actors ON COMMIT DROP AS
 SELECT u.id FROM users u, scope s
 WHERE u.name=s.marker AND u.phone ~ '^\+7000[0-9]{7}$' FOR UPDATE OF u;
CREATE TEMP TABLE tickets ON COMMIT DROP AS
 SELECT o.id FROM orders o JOIN actors a ON a.id=o.user_id CROSS JOIN scope s
 WHERE o.place_id=s.place AND o.customer_name=s.marker
 AND EXISTS (SELECT 1 FROM order_creation_requests k WHERE k.user_id=a.id AND k.order_id=o.id)
 FOR UPDATE OF o;
DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM orders o JOIN actors a ON a.id=o.user_id WHERE o.id NOT IN (SELECT id FROM tickets))
 OR EXISTS (SELECT 1 FROM reviews WHERE user_id IN (SELECT id FROM actors) OR order_id IN (SELECT id FROM tickets))
 OR EXISTS (SELECT 1 FROM payments WHERE order_id IN (SELECT id FROM tickets))
 OR EXISTS (SELECT 1 FROM favorites WHERE user_id IN (SELECT id FROM actors))
 OR EXISTS (SELECT 1 FROM customer_external_identities WHERE user_id IN (SELECT id FROM actors))
 OR EXISTS (SELECT 1 FROM carts c,scope s WHERE c.user_id IN (SELECT id FROM actors) AND c.place_id<>s.place)
 THEN RAISE EXCEPTION 'Unexpected related records, abort cleanup'; END IF;
END $$;
DELETE FROM order_status_events WHERE order_id IN (SELECT id FROM tickets);
DELETE FROM orders WHERE id IN (SELECT id FROM tickets);
DELETE FROM users WHERE id IN (SELECT id FROM actors);
\endif
COMMIT;
SELECT 'OK';
