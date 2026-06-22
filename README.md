## Cursor mcp.json

Use `/mcp` as the MCP server URL. OAuth discovery starts from the 401 challenge
on this endpoint.

The server defaults to OAuth mode for `/mcp`. Use `OAUTH_MODE=off` only for
local no-auth development.

```json
{
  "mcpServers": {
    "hotstuff": {
      "url": "https://your-public-host.example/mcp"
    }
  }
}
```

For local no-auth mode, use the same `/mcp` URL and provide credentials through
env vars or headers as needed.

## Tasks:
1) basic skeleton working (done)

2) Work on states so for per user session, same data can be shared across not calling sdk again (HTTP TRANSPORT)
   services: tools->services->sdk calls

   cache: src/cache
   in cache, only global instruments and about instruments 
    rn in stdio setup, there is a instrument.json bcz i wanted O(1) ig we can cache it simply in memeory map(), but there are few websockets where we can use TTL so here is a scope of optimisation.

   transport: src/transport/ stdio.ts , http.ts (tool should never know which transport are they using, like abstract)

   auth: src/auth/ jwt.ts, middleware.ts, session.ts

   prompts: will be better to write at tools level

   system prompt: can write

   resource layer: src/resources/docs.ts , faq.ts (just a modern practice)


3) actions,index,schema for info, exchange, etc for structuring (done)

4) add a structure for system prompt to handle

5) research on low computation , but more on hit ratio- sub task 1) optimise for stdio open source and 2) for http transport 

6) Auth: local and hosted modes

7) chat gpt app Widgets
