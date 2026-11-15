-- READ ONLY. Run as database owner against a protected staging copy BEFORE
-- applying 20260918000000. Output contains record/user IDs; handle as private.
-- Rows require human review against source evidence. Never auto-delete them.
BEGIN READ ONLY;
SELECT 'transaction_account_owner' issue,t.id resource_id,t.user_id FROM public.transactions t JOIN public.accounts a ON a.id=t.account_id WHERE t.user_id<>a.user_id
UNION ALL SELECT 'transfer_account_owner',t.id,t.user_id FROM public.transfers t JOIN public.accounts a ON a.id=t.from_account_id JOIN public.accounts b ON b.id=t.to_account_id WHERE t.user_id<>a.user_id OR t.user_id<>b.user_id
UNION ALL SELECT 'transaction_category',t.id,t.user_id FROM public.transactions t JOIN public.categories c ON c.id=t.category_id WHERE (c.user_id IS NOT NULL AND c.user_id<>t.user_id) OR c.type<>CASE WHEN t.type IN('income','interest') THEN 'income' ELSE 'expense' END
UNION ALL SELECT 'invalid_account_money',id,user_id FROM public.accounts WHERE initial_balance::text='NaN' OR initial_balance<0 OR initial_balance>999999999999.99 OR admin_fee::text='NaN' OR admin_fee>999999999999.99 OR interest_rate::text='NaN'
UNION ALL SELECT 'invalid_transaction_money_or_date',id,user_id FROM public.transactions WHERE amount::text='NaN' OR fee_amount::text='NaN' OR amount>999999999999.99 OR fee_amount>999999999999.99 OR NOT isfinite(transaction_date) OR transaction_date<'1900-01-01' OR transaction_date>(now() AT TIME ZONE 'Asia/Jakarta')::date
UNION ALL SELECT 'invalid_transfer_money_or_date',id,user_id FROM public.transfers WHERE amount::text='NaN' OR fee_amount::text='NaN' OR amount>999999999999.99 OR fee_amount>999999999999.99 OR NOT isfinite(transaction_date) OR transaction_date<'1900-01-01' OR transaction_date>(now() AT TIME ZONE 'Asia/Jakarta')::date;
-- Daily closing balance under the inferred opening rule. An overdraft at ANY
-- booked day blocks the upgrade, even if a later income restores today's total.
WITH openings AS(SELECT a.*,least((a.created_at AT TIME ZONE 'Asia/Jakarta')::date,coalesce((SELECT min(d) FROM(SELECT transaction_date d FROM public.transactions WHERE account_id=a.id UNION ALL SELECT transaction_date FROM public.transfers WHERE from_account_id=a.id OR to_account_id=a.id)x),(now() AT TIME ZONE 'Asia/Jakarta')::date)) d FROM public.accounts a),
movements AS(SELECT user_id,id account_id,d,initial_balance delta FROM openings UNION ALL SELECT user_id,account_id,transaction_date,CASE WHEN type IN('income','interest') THEN amount ELSE -amount END-fee_amount FROM public.transactions UNION ALL SELECT user_id,from_account_id,transaction_date,-amount-fee_amount FROM public.transfers UNION ALL SELECT user_id,to_account_id,transaction_date,amount FROM public.transfers),
balances AS(SELECT user_id,account_id,d,sum(sum(delta)) OVER(PARTITION BY user_id,account_id ORDER BY d) balance FROM movements GROUP BY user_id,account_id,d)
SELECT user_id,account_id,d AS negative_closing_date FROM balances WHERE balance<0;
SELECT user_id,access_status FROM public.profiles WHERE access_status='active'; -- all need trusted evidence before reactivation
COMMIT;
