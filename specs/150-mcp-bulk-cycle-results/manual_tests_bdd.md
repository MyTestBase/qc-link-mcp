# Manual tests (BDD): feature 150

## FR-3: large result recording
Given an open cycle with 450 cases, when the assistant records 450 results, then one merged outcome per result is shown and the cycle totals rise by 450.
Given a failure on the second chunk, then the first chunk stays recorded and the answer lists recorded, failed and not-sent results.
Given the same 450 sent again, then all are duplicates.

## FR-2: add by selection
Given an open cycle and a folder selection of 300 cases with 40 present, when called without a count, then nothing changes and 260 are shown; with the count, 260 are added.
Given a closed cycle, then it is refused by name.

## FR-4: bulk status by filter
Given 120 unrun cases in folder F, when the status skipped is requested, then a preview of 120 is shown; confirmed, the status is applied and totals reported.
Given a read token, then the tool is not offered.

## FR-1: many keys
Given a QC-Link with the lookup, when 100 keys are added, then one lookup request is made; on an older QC-Link the per-key path is used.
