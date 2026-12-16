# 6. Purchases and imports

## Purchases from RRA-registered suppliers (Purchases > RRA purchases)
When a supplier issues you an invoice through their own VSDC, RRA holds it for you.

1. Press **Get new from RRA** to download new purchases (each is downloaded once).
2. Open one, check the **purchase code** shown on it, and **map every line** to one of your items. The mapping is remembered for next time.
3. **Accept**: the purchase is booked, stock goes in at the cost excluding VAT, and the confirmation is sent to RRA.
4. Or **Reject**, with a reason: nothing is booked and RRA is told.

**A supplier refund** is marked "Refund". To accept it, choose the purchase the goods are returned from: the goods leave stock, and you cannot return more than was bought.

If a record from RRA cannot be read, a message says so and the request date does not move, so RRA sends it again. Tell your administrator.

## Manual purchases (Purchases)
For suppliers without an EBM, such as a local farm: choose the supplier, date, payment method, optional supplier invoice number, the purchase code if the supplier's invoice shows one, and the lines. It books stock, and the purchase is reported to RRA. A **purchase return** takes stock out, up to what was bought; a return of a return is not allowed.

## Suppliers
Purchases > Suppliers keeps the suppliers (name, TIN), their statements and the payments made to them.

## Imports (Purchases > Imports)
Customs declarations RRA holds for your TIN.

1. **Sync now** downloads what is new since the last request (or since the **request date** you type, which must be later than the last one), with the status (Waiting, Approved, Cancelled) and the value in RWF (foreign amount × exchange rate).
2. **Map** a declaration line to one of your items with the **landed cost**; if the units differ, give a conversion factor.
3. **Approve** (stock in and RRA told) or **Cancel**.
