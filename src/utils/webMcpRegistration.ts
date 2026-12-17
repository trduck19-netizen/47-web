/**
 * WebMCP Storefront Registration & Automated Browser Agent Detection (Phase 3 Wave 3.2)
 * - Registers read-only discovery tools via navigator.modelContext (WebMCP) when available
 * - Exposes window.__PINE_WEBMCP__ lightweight bridge (0 external packages)
 * - Detects automated browser agents so welcome/marketing popups do not block agent DOM workflows
 */

export interface WebMcpToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (args: Record<string, unknown>) => Promise<unknown>;
}

export function isAutomatedBrowserAgent(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  try {
    const navAny = navigator as Navigator & { modelContext?: unknown; webdriver?: boolean };
    if (navAny.modelContext) return true;
    if (navAny.webdriver === true) return true;
    const ua = String(navigator.userAgent || '');
    if (/ClaudeBot|ChatGPT-User|PerplexityBot|BrowserUse|MCP-Agent|OpenAI-Agent/i.test(ua)) {
      return true;
    }
    const qs = new URLSearchParams(window.location.search || '');
    if (qs.get('agent') === '1' || qs.get('webmcp') === '1') return true;
  } catch {}
  return false;
}

const WEBMCP_TOOLS: WebMcpToolSpec[] = [
  {
    name: 'search_digital_goods',
    description: 'Search approved digital products and agent consumables on Pine Universal Mall.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        category: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
      },
    },
    execute: async (args) => {
      const q = encodeURIComponent(String(args?.query || '').trim());
      const cat = encodeURIComponent(String(args?.category || '').trim());
      const limit = Math.max(1, Math.min(50, Number(args?.limit || 12) || 12));
      const res = await fetch(`/api/products?q=${q}&category=${cat}&limit=${limit}`, {
        headers: { Accept: 'application/json' },
      });
      return res.json();
    },
  },
  {
    name: 'get_product_details',
    description: 'Fetch detailed product specification, pricing, stock, and seller trust info.',
    inputSchema: {
      type: 'object',
      required: ['product_id'],
      properties: { product_id: { type: 'string' } },
    },
    execute: async (args) => {
      const pid = encodeURIComponent(String(args?.product_id || '').trim());
      const res = await fetch(`/api/products/${pid}`, { headers: { Accept: 'application/json' } });
      return res.json();
    },
  },
  {
    name: 'check_seller_trust',
    description: 'Check public store profile, reputation score, and trust badge status by slug.',
    inputSchema: {
      type: 'object',
      required: ['seller_slug'],
      properties: { seller_slug: { type: 'string' } },
    },
    execute: async (args) => {
      const slug = encodeURIComponent(String(args?.seller_slug || '').trim());
      const res = await fetch(`/api/stores/${slug}`, { headers: { Accept: 'application/json' } });
      return res.json();
    },
  },
  {
    name: 'list_bounties',
    description: 'List open buyer bounty requests for digital goods on the marketplace.',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
      },
    },
    execute: async (args) => {
      const cat = encodeURIComponent(String(args?.category || '').trim());
      const limit = Math.max(1, Math.min(50, Number(args?.limit || 20) || 20));
      const res = await fetch(`/api/bounties?category=${cat}&limit=${limit}`, {
        headers: { Accept: 'application/json' },
      });
      return res.json();
    },
  },
];

let _webMcpRegistered = false;

export function registerStorefrontWebMcp(): { registered: boolean; toolNames: string[] } {
  const toolNames = WEBMCP_TOOLS.map((t) => t.name);
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { registered: false, toolNames };
  }
  if (_webMcpRegistered) return { registered: true, toolNames };

  const winAny = window as Window & {
    __PINE_WEBMCP__?: {
      version: string;
      tools: WebMcpToolSpec[];
      invoke: (name: string, args?: Record<string, unknown>) => Promise<unknown>;
    };
  };
  winAny.__PINE_WEBMCP__ = {
    version: '1.0',
    tools: WEBMCP_TOOLS,
    invoke: async (name: string, args: Record<string, unknown> = {}) => {
      const found = WEBMCP_TOOLS.find((t) => t.name === name);
      if (!found) throw new Error(`WEBMCP_TOOL_NOT_FOUND:${name}`);
      return found.execute(args);
    },
  };

  try {
    const mc = (navigator as Navigator & { modelContext?: { registerTool?: (tool: WebMcpToolSpec) => void } }).modelContext;
    if (mc && typeof mc.registerTool === 'function') {
      for (const tool of WEBMCP_TOOLS) {
        mc.registerTool(tool);
      }
    }
  } catch {}

  _webMcpRegistered = true;
  return { registered: true, toolNames };
}
