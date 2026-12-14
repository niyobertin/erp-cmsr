# Manual checks for the certification run

Things an automated run cannot prove. Do them on the real equipment on the day of the run, tick the box, and attach the photo or
screenshot under `evidence/<runDate>/manual/` (the evidence zip includes that folder). Record who did it and when.

| # | Check | RRA rows | Evidence to attach | Done (name, date) |
|---|---|---|---|---|
| M1 | Print an NS on the **real 80 mm roll printer** and compare it block by block with the CIS specification (logo, header, TIN, items, tax labels, payments, ITEMS NUMBER, SDC information, CIS block, QR) | #7, #17, #32-#36, #46, #52 | photo of the paper next to the spec page | |
| M2 | Print a **58 mm** receipt (if a 58 mm printer is used) | #17, #18 | photo | |
| M3 | Print the **A4 / A5 invoice** on a normal printer | #18 | PDF printout photo | |
| M4 | **Scan the QR code** of a signed receipt with a phone; the text must be `ddmmyyyy#hhmmss#SDC#receipt no#internal data#signature` | #31 | screenshot of the scan result | |
| M5 | Print NR, CS, CR, TS, TR, PS and check the banners (REFUND with minus signs and the reference, COPY, TRAINING MODE, PROFORMA, THIS IS NOT AN OFFICIAL RECEIPT) | #9, #10, #11, #12, #55, #56, #57 | photos | |
| M6 | Print the X and Z reports on the receipt printer | #20 | photos | |
| M7 | Show the **printed original only once**: print an NS, try to print it again; the second print must be a COPY | #29, #30 | photos of both | |
| M8 | **Stop the official VSDC** and watch the POS turn "VSDC blocked" within 60 s; start it again and sell | #16, #22 | screen recording or screenshots | |
| M9 | A sale of **RWF 99,999,999,999.99** shows in full on screen and on the receipt | #19 | screenshot and photo | |
| M10 | Initialize the device with the **RRA-approved TIN, branch id and device serial** | #58 | screenshot of Settings > Devices | |
| M11 | Cut the VSDC computer's internet and confirm the 20 h warning and 24 h block on the official VSDC (or with RRA's help) | #22 | screenshots; the real offline result code | |
| M12 | Confirm with RRA: the duplicate-invoice answer, the offline-limit result code, the rejection status for purchases | - | email or note from RRA | |
