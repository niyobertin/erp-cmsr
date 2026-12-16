# 8. Settings and the VSDC

## Company and branches (Settings > Companies)
The company's name, TIN, address and branches. The receipt header shows the trade name and at least two address lines: if the company has only one, the branch's sector and district (or its name) is printed as the second. The company's own logo is printed when one is set; otherwise none. Each branch has its own warehouse, device and receipt counters.

## The VSDC device (Settings > Devices)
Each branch has one VSDC device, identified by **TIN, branch id and device serial number** approved by RRA.

1. Open the device and press **Initialize**. The VSDC answers with the SDC id and the MRC number, which are saved and printed on receipts.
2. Press **Sync codes** and **Sync item classes** to load the RRA lists (tax types, payment methods, item classifications). Tax rates come from RRA and cannot be edited here.
3. The page shows the last health check, the last contact with RRA and any sales block.

Errors on first use: *901* invalid device (check TIN, branch id, serial), *902* device already installed, *903* only the VSDC device can be used.

## RRA data and the sync queue
**Settings > RRA data** shows the synced lists. **Sync queue** shows what is waiting to be sent to RRA (items, stock, purchases) and what failed, with the reason and a **Retry** button. Items and stock are sent in the background and retried automatically.

## Printers, system, backups
- **Printers**: see chapter 4.
- **System settings**: CIS name and version (these are printed on receipts), and options such as requiring an open shift. **Buyer mobile number required on sales** is on by default because RRA requires the number on the receipt; keep it on for a certified system.
- **Backups**: encrypted database backups run every night; the page lists them, lets you take one now and test a restore. **Audit overview** and **audit tables** let an RRA auditor read the data without changing it.
- **Service mode**: only for a technician, to reset the TIN of a device after RRA approval. Keep it off normally.

## When the VSDC is not available
| What you see | Meaning | What to do |
|---|---|---|
| Red status "VSDC blocked" | The VSDC does not answer | Check the VSDC computer and network. Sales resume by themselves. |
| Amber banner "Sales will be blocked in 2 h" | 20 hours without contact with RRA | Reconnect the VSDC computer to the internet. |
| Red banner "VSDC_OFFLINE_LIMIT" | 24 hours without contact with RRA | Reconnect. The block lifts after the next successful answer. |
| "Purchase code invalid / already used" (881–883) | The buyer's code is wrong or used | Ask the buyer for the right code. |
| "Invalid customer TIN" (884) | The TIN is wrong or closed | Correct it or sell without a TIN. |
| A receipt is refused (921, 922) | RRA cannot accept the data | Show it to a manager; nothing was printed. |

A sale that was signed but whose answer was lost is recovered automatically with the same number, so no number is skipped or used twice.
