mcp.json ex:

{
  "mcpServers": {
    "hotstuff": {
      "url": "abcd...xyz/sse",  
      "headers": {
        "Authorization": "Bearer your-secret-token",
        "x-hotstuff-account-address": "0xYourAccountAddressHere",
        "x-hotstuff-agent-private-key": "0xYourAgentPrivateKeyHere"
      }
    }
  }
} 