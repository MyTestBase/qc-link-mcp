import { createTestCycle } from './cycleWrites.js';
import { updateTestCycleCases } from './cycleCaseWrites.js';
import { duplicateTestCycle, updateTestCycleStatus } from './cycleStatusWrites.js';
import { recordTestResults } from './resultWrites.js';
import { setCycleResultsByFilter } from './cycleBulkStatus.js';
import { createTestCase, updateTestCase } from './testCaseWrites.js';
import { defineCustomField } from './customFields.js';
import { linkTestCaseIssues, linkTestCaseRequirements } from './caseLinks.js';
import { syncTestCases } from './syncTestCases.js';
import { createSharedStep, deleteSharedStep, updateSharedStep } from './sharedStepWrites.js';
import { linkAutomation, unlinkAutomation, verifyAutomationLinks } from './automationLinks.js';
import { createCycleReportShare } from './cycleReportShares.js';
import type { WriteToolDefinition } from './types.js';

/**
 * The write group — feature 128, FR-1 / TD-3.
 *
 * Separate from `TOOL_REGISTRY` on purpose: the read registry's tests assert that nothing in it can
 * change QC-Link, and these tools are offered **only** to a read-write token. Each group is bounded
 * on its own (the cap exists so a model is not choosing among too many tools at once: 15, raised to 17 by feature 136 for its three write tools, to 18 by feature 150 for `set_cycle_results_by_filter`, and to 19 by feature 151 for `create_cycle_report_share`).
 *
 * **Exactly two tools here delete.** `delete_shared_step` (128 FR-6 AC-6.4 as amended by feature 135, owner D-2) — one
 * shared step group per call, exact-name confirmation, refused by QC-Link while any case uses it — and `unlink_automation`
 * (as amended by feature 136, owner D-1, 2026-11-11) — one automation link of one case, never a case, repository or run. Retiring a case is still
 * `status: deprecated`. Feature 129 added `update_test_cycle_status`, `duplicate_test_cycle` and `update_test_cycle_cases`;
 * feature 135 added the three shared step group tools.
 */
export const WRITE_TOOL_REGISTRY: readonly WriteToolDefinition[] = [
    createTestCycle,
    updateTestCycleStatus,
    duplicateTestCycle,
    updateTestCycleCases,
    recordTestResults,
    setCycleResultsByFilter,
    createTestCase,
    updateTestCase,
    defineCustomField,
    linkTestCaseRequirements,
    linkTestCaseIssues,
    syncTestCases,
    createSharedStep,
    updateSharedStep,
    deleteSharedStep,
    linkAutomation,
    unlinkAutomation,
    verifyAutomationLinks,
    createCycleReportShare,
];

export const MAX_WRITE_TOOLS = 19;
