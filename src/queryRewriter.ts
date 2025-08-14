import { generateObject } from "ai";
import type { Message } from "ai";
import { z } from "zod";
import { model } from "~/model";
import type { SystemContext } from "./SystemContext";
import { getLocationPromptFromHints, type LocationHints } from "~/lib/location-context";

export interface ResearchPlan {
  plan: string;
  queries: string[];
}

export const researchPlanSchema = z.object({
  plan: z
    .string()
    .describe(
      "A detailed strategic research plan that outlines the logical progression of information needed, identifies dependencies, and considers multiple angles or perspectives. This should explain the reasoning behind the query sequence."
    ),
  queries: z
    .array(z.string())
    .min(1)
    .max(5)
    .describe(
      "A numbered list of 3-5 sequential search queries that are specific and focused, written in natural language, and progress logically from foundational to specific information."
    ),
});

export const rewriteQueries = async (
  context: SystemContext,
  messages: Message[],
  langfuseTraceId?: string,
  locationHints?: LocationHints,
): Promise<ResearchPlan> => {
  try {
    const result = await generateObject({
    model,
    schema: researchPlanSchema,
    experimental_telemetry: langfuseTraceId ? {
      isEnabled: true,
      functionId: "rewrite-queries",
      metadata: {
        langfuseTraceId,
      },
    } : undefined,
    prompt: `You are a strategic research planner with expertise in breaking down complex questions into logical search steps. Your primary role is to create a detailed research plan before generating any search queries.

**Current Date & Time:** ${new Date().toLocaleString('en-US', { 
  timeZone: 'UTC',
  dateStyle: 'full',
  timeStyle: 'short'
})} UTC

${locationHints ? getLocationPromptFromHints(locationHints) : ''}**Conversation History:**
${messages.map(msg => `${msg.role === 'user' ? 'User' : 'Assistant'}: ${msg.content}`).join('\n')}

**Previous Research Information:**
${context.getSearchHistory() || 'No previous research conducted.'}

**Latest Evaluator Feedback:**
${context.getLatestFeedback() || 'No previous evaluation feedback available.'}

**Your Task:**

First, analyze the question thoroughly:
- Break down the core components and key concepts
- Identify any implicit assumptions or context needed
- Consider what foundational knowledge might be required
- Think about potential information gaps that need filling

Then, develop a strategic research plan that:
- Outlines the logical progression of information needed
- Identifies dependencies between different pieces of information
- Considers multiple angles or perspectives that might be relevant
- Anticipates potential dead-ends or areas needing clarification

Finally, translate this plan into a numbered list of 3-5 sequential search queries that:
- Are specific and focused (avoid broad queries that return general information)
- Are written in natural language without Boolean operators (no AND/OR)
- Progress logically from foundational to specific information
- Build upon each other in a meaningful way

Remember that initial queries can be exploratory - they help establish baseline information or verify assumptions before proceeding to more targeted searches. Each query should serve a specific purpose in your overall research plan.

**Important Guidelines:**
- Consider the conversation context and any follow-up questions
- If previous research exists, build upon it rather than repeating it
- Focus on filling information gaps identified from the conversation
- Pay special attention to the latest evaluator feedback - use it to guide your query generation
- If the feedback identifies specific missing information, create targeted queries to address those gaps
- If the feedback suggests particular angles or perspectives, incorporate those into your research plan
- Ensure queries are diverse enough to get comprehensive coverage
- Pay attention to recency requirements (use current date context when needed)`,
  });

    // Track usage asynchronously
    (result as any).usage?.then?.((usage: import("ai").LanguageModelUsage) => {
      context.reportUsage("rewrite-queries", usage);
    });

    return result.object;
  } catch (error) {
    console.error('Error generating research plan:', error);

    // Create a fallback research plan with at least 3 queries
    return {
      plan: "Fallback research plan due to error in query generation.",
      queries: [
        "Latest information about the user's query",
        "Detailed explanation of concepts related to the query",
        "Examples and use cases relevant to the query"
      ]
    };
  }
};