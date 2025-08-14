import { searchSerper, getFaviconUrl } from "~/serper";
import { bulkCrawlWebsites } from "~/crawler";
import { cacheWithRedis } from "~/server/redis/redis";
import { env } from "~/env";
import { SystemContext } from "./SystemContext";
import { getNextAction, type OurMessageAnnotation, type Action, type SearchAction } from "./getNextAction";
import { rewriteQueries } from "./queryRewriter";
import { answerQuestion } from "./answerQuestion";
import type { StreamTextResult, Message, streamText } from "ai";
import type { LocationHints } from "~/lib/location-context";
import { summarizeURL } from "~/summarizeURL";
import { checkIsSafe } from "./guardrails";
import { checkIfQuestionNeedsClarification, generateClarificationRequest } from "./clarification";

// Create cached version of bulk crawl function
const cachedBulkCrawlWebsites = cacheWithRedis(
  "bulkCrawlWebsites",
  bulkCrawlWebsites
);

export const searchWeb = async (query: string, abortSignal?: AbortSignal) => {
  const results = await searchSerper(
    { q: query, num: env.SEARCH_RESULTS_COUNT },
    abortSignal,
  );

  return results.organic.map((result) => ({
    title: result.title,
    link: result.link,
    snippet: result.snippet,
    date: result.date ?? null,
    position: result.position,
  }));
};

export const scrapePages = async (urls: string[]) => {
  const crawlResult = await cachedBulkCrawlWebsites({ urls });
  
  if (!crawlResult.success) {
    return {
      error: crawlResult.error,
      results: crawlResult.results.map(r => ({
        url: r.url,
        success: r.result.success,
        content: r.result.success ? r.result.data : r.result.error
      }))
    };
  }

  return {
    success: true,
    results: crawlResult.results.map(r => ({
      url: r.url,
      success: true,
      content: r.result.data
    }))
  };
};

export const runAgentLoop = async (
  messages: Message[], 
  onFinish?: Parameters<typeof streamText>[0]["onFinish"],
  writeMessageAnnotation?: (annotation: OurMessageAnnotation) => void,
  langfuseTraceId?: string,
  locationHints?: LocationHints
): Promise<StreamTextResult<Record<string, never>, string>> => {
  // Check if the query is safe to process
  const safetyCheck = await checkIsSafe(messages);
  
  if (safetyCheck.classification === "refuse") {
    // Return a safety refusal response
    const refusalMessage = safetyCheck.reason 
      ? `I cannot process this request: ${safetyCheck.reason}` 
      : "I cannot process this request as it violates our safety guidelines.";
    
    return answerQuestion(new SystemContext(), messages, { 
      isFinal: true, 
      onFinish, 
      langfuseTraceId, 
      locationHints,
      overrideAnswer: refusalMessage
    });
  }

  // A persistent container for the state of our system
  const ctx = new SystemContext();
  ctx.setMessageHistory(messages);

  // Check if the question needs clarification
  const clarificationCheck = await checkIfQuestionNeedsClarification(ctx, langfuseTraceId);
  
  if (clarificationCheck.needsClarification && clarificationCheck.reason) {
    // Return a clarification request
    const clarificationResult = generateClarificationRequest(ctx, clarificationCheck.reason, langfuseTraceId, onFinish);
    
    // Send token usage annotation after the clarification stream completes
    clarificationResult.usage.then(() => {
      if (writeMessageAnnotation) {
        writeMessageAnnotation({
          type: "TOKEN_USAGE",
          totalTokens: ctx.getTotalTokenUsage().totalTokens,
        });
      }
    });
    
    return clarificationResult;
  }

  // A loop that continues until we have an answer
  // or we've taken 10 actions
  while (!ctx.shouldStop()) {
    // Step 1: Generate research plan and queries
    const researchPlan = await rewriteQueries(ctx, messages, langfuseTraceId, locationHints);
    
    // Step 2: Execute all queries in parallel and search based on them
    const allSearchPromises = researchPlan.queries.map(async (query) => {
      // Search the web for this query
      const searchResults = await searchWeb(query);
      
      // Extract URLs to scrape
      const urlsToScrape = searchResults.map(r => r.link);
      
      // Create search action for UI display
      const searchActionWithUrls: SearchAction = {
        type: "search",
        title: `Researching: ${query}`,
        reasoning: `Executing planned query: ${query}`,
        query: query,
        urls: urlsToScrape
      };
      
      // Send annotation for this query
      if (writeMessageAnnotation) {
        writeMessageAnnotation({
          type: "NEW_ACTION",
          action: searchActionWithUrls,
        });
      }
      
      return { query, searchResults, urlsToScrape };
    });

    // Wait for all search queries to complete
    const allSearchData = await Promise.all(allSearchPromises);
    
    // Collect all sources from all queries and emit sources annotation once
    const allSources = allSearchData.flatMap(({ searchResults }) => 
      searchResults.map(result => ({
        title: result.title,
        link: result.link,
        snippet: result.snippet,
        favicon: getFaviconUrl(result.link),
      }))
    );
    
    // Emit sources annotation once for all queries
    if (writeMessageAnnotation && allSources.length > 0) {
      writeMessageAnnotation({
        type: "SOURCES",
        sources: allSources,
      });
    }
    
    // Now proceed with scraping and summarization for each query
    const allSearchResultsPromises = allSearchData.map(async ({ query, searchResults, urlsToScrape }) => {
      // Scrape the URLs in parallel
      const scrapeResults = await scrapePages(urlsToScrape);
      
      // Summarize each URL's content in parallel
      const summaryPromises = searchResults.map(async (searchResult, index) => {
        const scrapeResult = scrapeResults.results[index];
        
        if (!scrapeResult?.success) {
          // If scraping failed, return result with error message as summary
          return {
            date: searchResult.date ?? new Date().toISOString(),
            title: searchResult.title,
            url: searchResult.link,
            snippet: searchResult.snippet,
            summary: `Error scraping: ${scrapeResult?.content ?? 'Unknown error'}`
          };
        }

        // Summarize the content
        const urlSummary = await summarizeURL({
          query: query,
          url: searchResult.link,
          title: searchResult.title,
          date: searchResult.date ?? new Date().toISOString(),
          content: scrapeResult.content,
          conversationHistory: messages,
        }, langfuseTraceId);

        return {
          date: searchResult.date ?? new Date().toISOString(),
          title: searchResult.title,
          url: searchResult.link,
          snippet: searchResult.snippet,
          summary: urlSummary.summary,
        };
      });

      const resultsWithSummaries = await Promise.all(summaryPromises);
      
      return {
        query: query,
        results: resultsWithSummaries
      };
    });

    // Wait for all queries to complete
    const allSearchResults = await Promise.all(allSearchResultsPromises);
    
    // Step 3: Save all search results to context
    allSearchResults.forEach(searchResult => {
      ctx.reportSearch(searchResult);
    });

    // Step 4: Decide whether to continue or answer
    const nextAction = await getNextAction(ctx, messages, langfuseTraceId, locationHints);

    // Store the feedback in context for use by the query rewriter in the next iteration
    ctx.setLatestFeedback(nextAction.feedback);

    // Send annotation about the decision
    if (writeMessageAnnotation) {
      writeMessageAnnotation({
        type: "NEW_ACTION",
        action: nextAction as Action,
      });
    }

    if (nextAction.type === "answer") {
      const result = answerQuestion(ctx, messages, { isFinal: false, onFinish, langfuseTraceId, locationHints });
      
      // Send token usage annotation after the stream completes
      result.usage.then(() => {
        if (writeMessageAnnotation) {
          writeMessageAnnotation({
            type: "TOKEN_USAGE",
            totalTokens: ctx.getTotalTokenUsage().totalTokens,
          });
        }
      });
      
      return result;
    }

    // If continue, we increment the step counter and loop again
    ctx.incrementStep();
  }

  // If we've taken 10 actions and still don't have an answer,
  // we ask the LLM to give its best attempt at an answer
  const finalResult = answerQuestion(ctx, messages, { isFinal: true, onFinish, langfuseTraceId, locationHints });
  
  // Send token usage annotation after the final stream completes
  finalResult.usage.then(() => {
    if (writeMessageAnnotation) {
      writeMessageAnnotation({
        type: "TOKEN_USAGE",
        totalTokens: ctx.getTotalTokenUsage().totalTokens,
      });
    }
  });
  
  return finalResult;
};