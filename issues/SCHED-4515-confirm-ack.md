---
id: SCHED-4515
title: Ack asks to confirm, naming the incident id
status: done
plan: R7
---

Found in the step-1 recording (00:19): a new incident arrived while the pointer rested on INC-8449's Ack;
every row moved down one row and the click acked INC-8444 instead. Nothing said so.

Product's decision: new incidents stay live at the top and Ack stays on the row, but Ack asks to confirm, and
the confirm names the incident id.

- Ack opens a confirm (`data-testid="confirm"`) that names the clicked row's incident id, severity, service,
  region and summary. Nothing is sent yet.
- `confirm-ack` sends `api.ack(id)` for the named incident; `confirm-cancel` (or Escape) closes it and sends nothing.

Acceptance: an Ack that lands on the wrong row shows the wrong id in the confirm; cancel, Ack the right row,
the confirm names it, confirm acks that incident only.
