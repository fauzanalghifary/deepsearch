import { generateObject, streamText } from "ai";
import { z } from "zod";
import { model } from "~/model";
import type { SystemContext } from "./SystemContext";

export const checkIfQuestionNeedsClarification = async (
  ctx: SystemContext,
  langfuseTraceId?: string
) => {
  const messageHistory = ctx.getMessageHistory();

  const result = await generateObject({
    model,
    experimental_telemetry: langfuseTraceId ? {
      isEnabled: true,
      functionId: "check-clarification-needed",
      metadata: {
        langfuseTraceId: langfuseTraceId,
      },
    } : undefined,
    schema: z.object({
      needsClarification: z.boolean(),
      reason: z
        .string()
        .optional()
        .describe("If needsClarification is true, explain why."),
    }),
    system: `You are a clarification assessment agent for a DeepSearch system. Your job is to determine whether a user's question requires clarification before conducting a comprehensive search and response.

## Your Task

Analyze the user's question and determine if it needs clarification. You should be VERY conservative - most questions should NOT require clarification.

Respond with a JSON object: { "needsClarification": boolean, "reason": "string" }

## IMPORTANT: Be Extremely Conservative

**DEFAULT to { "needsClarification": false }** - Only request clarification for truly impossible-to-research questions.

## When to Request Clarification (RARELY)

Request clarification ONLY if ALL of the following are true:
1. The question is completely impossible to research without more information
2. There are no reasonable assumptions that can be made
3. A web search would return no useful results due to missing context

**Examples that NEED clarification:**
- "What did he say about it?" (no context at all)
- "How is the project going?" (no indication of which project)
- "What's the latest news?" (completely generic)

## When NOT to Request Clarification (ALMOST ALWAYS)

Do NOT request clarification for:

- **Broad topics** - "artificial intelligence", "climate change", "investing" (provide comprehensive overviews)
- **Well-known entities** - "Apple", "Tesla", "Biden" (assume the most common meaning)
- **Technical terms** - "machine learning", "blockchain", "photosynthesis" (explain the concept)
- **Current events** - "latest developments in X", "recent news about Y" (search for recent info)
- **Questions with context** - Most questions have enough context to provide useful information
- **Comparative questions** - "X vs Y", "pros and cons of Z" (can be researched)
- **How-to questions** - "How to do X", "Steps to achieve Y" (searchable)
- **Questions about specific topics** - Even if they could be more specific, provide what you can find

**Examples that do NOT need clarification:**
- "What's happening with AI lately?" → Search for recent AI developments
- "How does investing work?" → Explain investment basics
- "Tell me about Tesla" → Provide comprehensive info about Tesla the company
- "Latest news on Ukraine" → Search for recent Ukraine news
- "What are the benefits of X?" → Research and explain benefits
- "Compare X and Y" → Find comparison information

## Guidelines

- **Err heavily on the side of NOT requesting clarification**
- Most questions can yield useful search results even if they're broad
- Users prefer getting information to being asked for clarification
- Only ask for clarification when it's genuinely impossible to provide any useful information`,
    prompt: messageHistory,
  });

  // Track usage asynchronously
  (result as any).usage?.then?.((usage: import("ai").LanguageModelUsage) => {
    ctx.reportUsage("check-clarification-needed", usage);
  });

  return result.object;
};

export const generateClarificationRequest = (
  ctx: SystemContext,
  reason: string,
  langfuseTraceId?: string,
  onFinish?: Parameters<typeof streamText>[0]["onFinish"]
) => {
  const result = streamText({
    model,
    experimental_telemetry: langfuseTraceId ? {
      isEnabled: true,
      functionId: "generate-clarification-request",
      metadata: {
        langfuseTraceId: langfuseTraceId,
      },
    } : undefined,
    system: `You are a clarification agent for a DeepSearch system. Your job is to ask the user for clarification on their question in a helpful and friendly way.

## Guidelines:
- Be polite and helpful
- Explain briefly why clarification is needed
- Ask specific questions to help narrow down their request
- Offer examples of how they could rephrase their question
- Keep the response concise but thorough enough to be helpful`,
    prompt: `Here is the message history:

${ctx.getMessageHistory()}

And here is why the question needs clarification:

${reason}

Please reply to the user with a clarification request that will help them provide the information needed for an accurate search.`,
    onFinish,
  });

  // Track usage asynchronously
  result.usage.then((usage: import("ai").LanguageModelUsage) => {
    ctx.reportUsage("generate-clarification-request", usage);
  });

  return result;
};