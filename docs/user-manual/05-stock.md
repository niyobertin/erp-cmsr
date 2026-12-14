# 5. Stock

Every stock change goes through one ledger and is reported to RRA (stock in or out, then the remaining quantity). Nothing else changes stock.

## Items (Catalogue > Items)
**New item**: choose the RRA **item classification** (it fills in the tax type), the product type (raw material, finished product, service), name, origin country, packaging unit, quantity unit, tax type (A, B, C, D), default price (VAT included), optional barcode, batch number, safety stock and expiry tracking. The **item code is generated** (origin + type + packaging unit + quantity unit + number) and never changes. Saving sends the item to RRA. An item that failed can be re-sent with **Send to RRA again**. Items cannot be deleted, only deactivated.

![Items](screenshots/items.png)

## Categories
Group items for reports and filters (Catalogue > Categories).

## Balances and movements (Inventory)
**Stock balances** shows quantity and average cost per item and warehouse. **Movements** lists every change with its type and RRA movement number.

## Adjustments
Opening stock, write-offs (damage, loss) and increases, each with a reason. Opening stock is type 06.

## Transfers
Move stock between branches: the sender creates and sends it, the receiver confirms.

## Stock counts
Count a warehouse, compare with the system, and approve the differences, which become adjustments. **Closing stock** and **Low stock** (below the safety quantity) are reports; **Expiry** lists batches about to expire.

## Processing
Turn raw materials into finished products with a recipe: the inputs go out and the outputs come in.
