import type { Message } from "ai";
import type { LanguageModelUsage } from "ai";

type SearchResult = {
  date: string;
  title: string;
  url: string;
  snippet: string;
summary: string;
};

type SearchHistoryEntry = {
  query: string;
  results: SearchResult[];
};

type UsageEntry = {
  source: string;
  usage: LanguageModelUsage;
};

export class SystemContext {
  /**
   * The current step in the loop
   */
  private step = 0;

  /**
   * The history of all searches (including scraped content)
   */
  private searchHistory: SearchHistoryEntry[] = [];

  /**
   * The most recent feedback from getNextAction
   */
  private latestFeedback: string | null = null;

  /**
   * The original message history from the user
   */
  private messageHistory: Message[] = [];

  /**
   * Track token usage across all LLM calls
   */
  private tokenUsage: UsageEntry[] = [];

  shouldStop() {
    return this.step >= 10;
  }

  incrementStep() {
    this.step++;
  }

  reportSearch(search: SearchHistoryEntry) {
    this.searchHistory.push(search);
  }

  setLatestFeedback(feedback: string) {
    this.latestFeedback = feedback;
  }

  getLatestFeedback(): string | null {
    return this.latestFeedback;
  }

  getSearchHistory(): string {
    return this.searchHistory
      .map((search) =>
        [
          `## Query: "${search.query}"`,
          ...search.results.map((result) =>
            [
              `### ${result.date} - ${result.title}`,
              result.url,
              result.snippet,
              `<summary>`,
              result.summary,
              `</summary>`,
            ].join("\n\n"),
          ),
        ].join("\n\n"),
      )
      .join("\n\n");
  }

  // Legacy methods for compatibility - these now just use searchHistory
  getQueryHistory(): string {
    return this.getSearchHistory();
  }

  getScrapeHistory(): string {
    // Return empty string since scraping is now integrated into search
    return "";
  }

  setMessageHistory(messages: Message[]) {
    this.messageHistory = messages;
  }

  getMessageHistory(): string {
    return this.messageHistory
      .map((msg) => {
        if (msg.role === "user") {
          return `<User>${msg.content}</User>`;
        } else if (msg.role === "assistant") {
          return `<Assistant>${msg.content}</Assistant>`;
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }

  reportUsage(source: string, usage: LanguageModelUsage) {
    this.tokenUsage.push({ source, usage });
  }

  getTotalTokenUsage(): LanguageModelUsage {
    return this.tokenUsage.reduce(
      (total, entry) => ({
        promptTokens: total.promptTokens + entry.usage.promptTokens,
        completionTokens: total.completionTokens + entry.usage.completionTokens,
        totalTokens: total.totalTokens + entry.usage.totalTokens,
      }),
      { promptTokens: 0, completionTokens: 0, totalTokens: 0 }
    );
  }

  getUsageEntries(): UsageEntry[] {
    return [...this.tokenUsage];
  }
}