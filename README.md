## on linux first run:
rem, its like "i will find your mcp config and kill them!" so it can disturb pre mcp if you hjave connected
find ~ -name "mcp.json" -type f -delete

then,
## mcp.json ex:

{
  "mcpServers": {
    "hotstuff": {
      "url": "abcd...xyz/sse",  
      "headers": {
        "Authorization": "Bearer your-secret-token",  //can remove
        "x-hotstuff-account-address": "0xYourAccountAddressHere",
        "x-hotstuff-agent-private-key": "0xYourAgentPrivateKeyHere"
      }
    }
  }
} 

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