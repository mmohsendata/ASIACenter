/* Shared application state (globals used across feature modules). */

let db = { courses: [], allocations: [], rooms: [], roomColors: {}, workspace: [], dailyPayments: [], expenses: [], owners: [], closings: [] };

let currentPermissions = new Set();

let authSetupRequired = false;
let dataVersion = null; // server data version this page was loaded from (overwrite protection)

let selectedAllocationRooms = null;

// Current state
let currentCourseIndex = null;

let dashboardMode = 'filter';

let dashboardHighlightFilter = null;

let dashboardHighlightCard = null;

const dashboardChartHitRegions = new Map();

let dashboardSnapshot = null; // figures computed by renderDashboard, shared with the customizable board
