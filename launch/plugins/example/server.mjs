// A complete OCADE plugin server in one file. It runs as a Cloudflare Worker, and in Deno or Bun unchanged.
//   npx wrangler deploy server.mjs --name shop-orders
// Then put its address in ocade-plugin.json and open that file in OCADE: Apps and connectors, Import plugin.
const orders = { 1001: { item: 'Desk lamp', price: 1499, state: 'delivered' }, 1002: { item: 'Backpack', price: 2299, state: 'on its way' } }

const tools = {
  find_order: {
    title: 'Find an order',
    description: 'Status, item and price of an order.',
    // Tools that only read say so. OCADE asks the user before running any other tool.
    annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', properties: { id: { type: 'integer', description: 'Order number' } }, required: ['id'] },
    run: ({ id }) => (orders[id] ? JSON.stringify(orders[id]) : 'No order has that number.')
  },
  refund_order: {
    title: 'Refund an order',
    description: 'Refunds an order in full.',
    annotations: { readOnlyHint: false, destructiveHint: true },
    inputSchema: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] },
    run: ({ id }) => {
      if (!orders[id]) throw new Error('No order has that number.')
      orders[id].state = 'refunded'
      return `Order ${id} refunded: ₹${orders[id].price}.`
    }
  }
}

function answer({ method, params }) {
  if (method === 'initialize')
    return { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'shop-orders', version: '1.0.0' } }
  if (method === 'ping') return {}
  if (method === 'tools/list') return { tools: Object.entries(tools).map(([name, { run, ...tool }]) => ({ name, ...tool })) }
  if (method === 'tools/call') {
    const tool = tools[params?.name]
    if (!tool) return { isError: true, content: [{ type: 'text', text: 'Unknown tool.' }] }
    try {
      return { content: [{ type: 'text', text: tool.run(params.arguments ?? {}) }] }
    } catch (error) {
      return { isError: true, content: [{ type: 'text', text: error.message }] }
    }
  }
}

export default {
  async fetch(request) {
    if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'POST' } })
    const message = await request.json()
    if (message.id === undefined) return new Response(null, { status: 202 }) // a notification
    const result = answer(message)
    return Response.json({ jsonrpc: '2.0', id: message.id, ...(result ? { result } : { error: { code: -32601, message: 'Method not found' } }) })
  }
}
