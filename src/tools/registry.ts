import { getProject, listProjects } from './projects.js';
import { getRequirement, listRequirements, listUncoveredRequirements } from './requirements.js';
import { getTestCase, listTestCases, listTestFolders } from './testCases.js';
import { getTestCycle, listTestCycles } from './testCycles.js';
import { getIssue, listIssues } from './issues.js';
import { searchProject } from './search.js';
import { qcLinkRead } from './escapeHatch.js';
import { listCustomFields } from './customFields.js';
import { getSharedSteps } from './sharedSteps.js';
import { listAutomationLinks } from './automationLinks.js';
import { getExecutionHistory } from './executionHistory.js';
import { getTestPlan, listTestPlans } from './testPlans.js';
import { getMilestoneTesting } from './milestoneTesting.js';
import { listCycleReportShares } from './cycleReportShares.js';
import type { ToolDefinition } from './types.js';

/**
 * The tool surface — feature 106, FR-9 / FR-14.
 *
 * **This array is what the tests assert against**, not a hand-written inventory beside it. A list
 * maintained separately passes while missing the tool added later, which is exactly the failure the
 * backend's parity sweep hit and had to be rebuilt to avoid.
 *
 * The cap is 22 (raised from 21 by feature 151, owner approval 2026-12-18, for `list_cycle_report_shares`; from 17 by feature 144, owner D-2 2026-12-02, for `get_execution_history`, `list_test_plans`, `get_test_plan` and `get_milestone_testing`; AC-9.1 as amended by feature 136, owner D-2 2026-11-11, for `list_automation_links`; it was 16 after feature 135, owner D-1, for `get_shared_steps`, and 15 before). Qase shipped 83 low-level tools and deliberately collapsed them to ~30,
 * citing token usage and model accuracy; the lesson was available for free and `BRD-INTEG-2` §2.5
 * says to take it. Tools here are grouped by **what a QA is trying to do**, not by endpoint — which
 * is why there is no `list_executions`: nobody wants executions, they want to know how a cycle went.
 */
export const TOOL_REGISTRY: readonly ToolDefinition[] = [
    // Orientation
    listProjects,
    getProject,
    searchProject,
    // What is specified, and what covers it
    listRequirements,
    getRequirement,
    listUncoveredRequirements,
    // What is tested
    listTestFolders,
    listTestCases,
    getTestCase,
    getSharedSteps,
    listAutomationLinks,
    // How testing went
    listTestCycles,
    getTestCycle,
    getExecutionHistory,
    listTestPlans,
    getTestPlan,
    getMilestoneTesting,
    listCycleReportShares,
    // What is broken
    listIssues,
    getIssue,
    // Everything else
    listCustomFields,
    qcLinkRead,
];

/** AC-9.1's bound, in one place so the test and the server agree on it. */
export const MAX_DEFAULT_TOOLS = 22;
