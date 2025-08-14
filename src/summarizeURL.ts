import { generateText } from "ai";
import type { Message } from "ai";
import { summarizerModel } from "~/model";
import { cacheWithRedis } from "~/server/redis/redis";

export interface URLSummaryInput {
  query: string;
  url: string;
  title: string;
  date: string;
  content: string;
  conversationHistory: Message[];
}

export interface URLSummary {
  url: string;
  title: string;
  date: string;
  summary: string;
}

const uncachedSummarizeURL = async (input: URLSummaryInput, langfuseTraceId?: string): Promise<URLSummary> => {
  const { query, url, title, date, content, conversationHistory } = input;

  // Create conversation context
  const conversationContext = conversationHistory.length > 0 
    ? `\n\nConversation History:\n${conversationHistory.map(msg => `${msg.role === 'user' ? 'User' : 'Assistant'}: ${msg.content}`).join('\n')}`
    : '';

  const { text: summary } = await generateText({
    model: summarizerModel,
    experimental_telemetry: langfuseTraceId ? {
      isEnabled: true,
      functionId: "summarize-url",
      metadata: {
        langfuseTraceId,
        url,
        query,
      },
    } : undefined,
    prompt: `You are a research extraction specialist. Given a research topic and raw web content, create a thoroughly detailed synthesis as a cohesive narrative that flows naturally between key concepts.

Extract the most valuable information related to the research topic, including relevant facts, statistics, methodologies, claims, and contextual information. Preserve technical terminology and domain-specific language from the source material.

Structure your synthesis as a coherent document with natural transitions between ideas. Begin with an introduction that captures the core thesis and purpose of the source material. Develop the narrative by weaving together key findings and their supporting details, ensuring each concept flows logically to the next.

Integrate specific metrics, dates, and quantitative information within their proper context. Explore how concepts interconnect within the source material, highlighting meaningful relationships between ideas. Acknowledge limitations by noting where information related to aspects of the research topic may be missing or incomplete.

Important guidelines:
- Maintain original data context (e.g., "2024 study of 150 patients" rather than generic "recent study")
- Preserve the integrity of information by keeping details anchored to their original context
- Create a cohesive narrative rather than disconnected bullet points or lists
- Use paragraph breaks only when transitioning between major themes

Critical Reminder: If content lacks a specific aspect of the research topic, clearly state that in the synthesis, and you should NEVER make up information and NEVER rely on external knowledge.

Research Topic/Query: ${query}${conversationContext}

Source Information:
- URL: ${url}
- Title: ${title}
- Date: ${date}

Web Content to Summarize:
${content}

Please provide a detailed synthesis of this content as it relates to the research topic "${query}".`,
  });

  return {
    url,
    title,
    date,
    summary,
  };
};

// Create cached version of the summarize function
export const summarizeURL = cacheWithRedis(
  "summarizeURL",
  uncachedSummarizeURL
);