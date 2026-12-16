# 2. Selling

## The POS till (Sales > POS)
The till is built for speed. The product grid is on the left (60 %) and the cart on the right (40 %).

1. **Find a product**: tap it, type in the search bar (name, item code or barcode), or scan a barcode.
2. **Quantity and price**: change the quantity in the cart. Where your role allows it, give a **discount** on a line. The discount is applied before tax and printed on the receipt.
3. **Customer** (optional): choose a customer from the list, or type a **buyer TIN** to have it checked with RRA. The buyer's mobile number is always asked for (see below).
4. **Purchase code**: when the buyer has a TIN and RRA requires it, enter the 6-character purchase code. It is checked and cannot be used twice.
5. **Pay**: press Pay. Choose the payment method (cash, mobile money, card, bank and others from the RRA list).
6. **Split payment**: add more than one method. The amounts must add up to the total.
7. **Confirm**: the sale is sent to the VSDC, which signs it. The receipt then shows on the screen and prints.

If the VSDC refuses or does not answer, **nothing is printed and nothing is recorded as a sale**. The message says what to do, and the cart stays so you can try again.

![POS till](screenshots/pos.png)

### Stock warnings
A sale is blocked when an item is not in stock. For items with expiry dates the till suggests the batch that expires first (FEFO).

## Wholesale invoices (Sales > Wholesale invoice)
For larger sales with a named customer: add lines, set prices and discounts, choose the customer, payment terms and payment. A customer with a credit limit can buy on credit; the invoice then shows the **balance owed** and its due date. Exceeding the limit needs a manager's override.

## The buyer's mobile number
RRA requires it on the receipt, so every sale, training sale and proforma asks for it (07XXXXXXXX), with or without a TIN. A saved customer's number is filled in for you.

## Sales orders (Sales > Sales orders)
A customer order that is confirmed first and invoiced later. Status goes Draft, Confirmed, Invoiced. Invoicing an order makes a normal signed sale.

## Invoices list (Sales > Invoices)
Every signed sale, refund and copy. Search by customer, TIN or invoice number and filter by status, credit or open balance. **Click a row** to open the receipt. In the panel you can:

- see who issued it, the SDC receipt number and, for a refund or copy, **which invoice it refers to**;
- download it as a PDF on **A4** or on an **80 mm** roll;
- **print the original** (only once) or **print a copy**.

The original of a sale or refund is handed over **once**, whether you print it or download it. After that, printing or downloading makes a signed **copy** (CS/CR), marked COPY. Training and proforma documents are marked as such and can be downloaded again.

![Invoices](screenshots/invoices.png)
