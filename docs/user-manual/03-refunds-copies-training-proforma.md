# 3. Refunds, copies, training and proforma

## Refunds (NR)
A signed sale cannot be changed. To return goods or money, refund it:

1. Open the invoice (Sales > Invoices) and choose **Refund**.
2. Pick the lines and quantities to return. You cannot return more than was sold, counting earlier refunds.
3. Choose the **reason**, write a short justification and the name of the person receiving the refund, and choose how the money is returned.
4. Confirm. The VSDC signs a refund receipt (NR) that **prints the original receipt number** ("REF. NORMAL RECEIPT#") and a minus sign in front of every amount. Stock goes back in.

The original invoice stays as it was, with its refunded quantities tracked per line. The refund's panel in the invoices list shows **Refers to invoice** with a link to the original.

## Copies (CS / CR)
The original receipt prints only once. Any later print is a **copy**: open the invoice and choose **Print copy**. The copy carries the same lines, amounts and taxes, the word **COPY** and the text "THIS IS NOT AN OFFICIAL RECEIPT". A copy of a copy is not allowed.

## Training mode (TS / TR)
For practice. **Sales > Training till** looks like the normal till but its receipts are marked **TRAINING MODE**, are signed on the training endpoint, never touch stock and never count in the reports. **Training documents** lists them. Only users with the training permission see it.

## Proforma (PS)
A quotation the customer can keep.

- **Sales > Proforma till** (or Sales > Proformas > New proforma) builds it like a sale, with a "valid until" date.
- It is signed (label PS), printed on an A4 PDF that says **PROFORMA** and "not an official receipt", and moves **no stock**.
- When the customer accepts, press **Convert**: the proforma becomes a normal signed sale with the payment. A converted proforma shows as Converted.
- A proforma can be emailed as a PDF.

![Proformas](screenshots/proformas.png)
