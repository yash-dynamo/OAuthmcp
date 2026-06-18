## on linux first run:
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
1) basic skeleton working
2) Work on states so for per user session, same data can be shared across not calling sdk again
3) actions,index,schema for info, exchange, etc for structuring
4) add a structure for system prompt to handle 
5) research on low computation , but more on hit ratio

6) Auth

7) chat gpt app Widgets