import type { JSONValue, Message } from "ai";
import {
  createDataStreamResponse,
  appendResponseMessages,
} from "ai";
import { and, count, gte, eq } from "drizzle-orm";
import { auth } from "~/server/auth";
import { db } from "~/server/db";
import { users, requests } from "~/server/db/schema";
import { upsertChat } from "~/server/db/chats";
import { generateChatTitle } from "~/lib/generate-chat-title";
import { Langfuse } from "langfuse";
import { geolocation } from "@vercel/functions";
import { env } from "~/env";
import { streamFromDeepSearch } from "~/deep-search";
import { checkRateLimit, recordRateLimit, type RateLimitConfig } from "~/server/rate-limit";
import type { OurMessageAnnotation } from "~/getNextAction";

type MessageWithAnnotations = Message & { annotations?: unknown };

const langfuse = new Langfuse({
  environment: env.NODE_ENV,
});

export const maxDuration = 60;

const DAILY_REQUEST_LIMIT = 1; // Max requests per user per day

export async function POST(request: Request) {
  const session = await auth();

  if (!session?.user?.id) {
    return new Response('Unauthorized', { status: 401 });
  }

  // Create initial trace (sessionId will be updated later)
  const trace = langfuse.trace({
    name: "chat",
    userId: session.user.id,
  });
  
  // Get user info including admin status
  const userSpan = trace.span({
    name: "db-get-user-info",
    input: { userId: session.user.id }
  });

  const user = await db
    .select()
    .from(users)
    .where(eq(users.id, session.user.id))
    .limit(1);

  userSpan.end({
    output: { 
      userFound: user.length > 0,
      isAdmin: user[0]?.isAdmin ?? false
    }
  });

  if (user.length === 0) {
    return new Response('User not found', { status: 404 });
  }

  const currentUser = user[0];

  // Check rate limit if user is not admin
  if (!currentUser?.isAdmin) {
    // Get start of today in UTC
    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);

    // Count requests made today by this user
    const rateLimitSpan = trace.span({
      name: "db-check-rate-limit",
      input: { 
        userId: session.user.id,
        todayStart: todayStart.toISOString(),
        limit: DAILY_REQUEST_LIMIT
      }
    });

    const requestCount = await db
      .select({ count: count() })
      .from(requests)
      .where(
        and(
          eq(requests.userId, session.user.id),
          gte(requests.createdAt, todayStart)
        )
      );

    const todayRequestCount = requestCount[0]?.count ?? 0;

    rateLimitSpan.end({
      output: { 
        requestCount: todayRequestCount,
        limitExceeded: todayRequestCount >= DAILY_REQUEST_LIMIT
      }
    });

    if (todayRequestCount >= DAILY_REQUEST_LIMIT) {
      return new Response(
        JSON.stringify({
          error: 'Rate limit exceeded',
          message: `You have exceeded the daily limit of ${DAILY_REQUEST_LIMIT} requests. Please try again tomorrow.`,
        }),
        {
          status: 429,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }
  }

  // Record this request
  const recordRequestSpan = trace.span({
    name: "db-record-request",
    input: { userId: session.user.id }
  });

  await db.insert(requests).values({
    userId: session.user.id,
  });

  recordRequestSpan.end({
    output: { recorded: true }
  });

  const body = await request.json() as {
    messages: Array<Message>;
    chatId: string;
    isNewChat?: boolean;
  };

  // Global rate limiting for LLM calls
  const globalRateLimitConfig: RateLimitConfig = {
    maxRequests: 1,
    maxRetries: 3,
    windowMs: 5_000, // 5 seconds
    keyPrefix: "global_llm",
  };

  const rateLimitCheck = await checkRateLimit(globalRateLimitConfig);

  if (!rateLimitCheck.allowed) {
    console.log("Global rate limit exceeded, waiting...");
    const isAllowed = await rateLimitCheck.retry();
    
    if (!isAllowed) {
      return new Response(
        JSON.stringify({
          error: 'Global rate limit exceeded',
          message: 'Too many requests across all users. Please try again in a few seconds.',
        }),
        {
          status: 429,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }
  }

  // Record the LLM request
  await recordRateLimit(globalRateLimitConfig);

  // Get user location for context
  if (process.env.NODE_ENV === "development") {
    request.headers.set("x-vercel-ip-country", "UK");
    request.headers.set("x-vercel-ip-country-region", "GB");
    request.headers.set("x-vercel-ip-city", "Oxford");
  }

  const { longitude, latitude, city, country } = geolocation(request);

  const requestHints = {
    longitude,
    latitude,
    city,
    country,
  };

  return createDataStreamResponse({
    execute: async (dataStream) => {
      const { messages, chatId, isNewChat = false } = body;
      
      // Use the chatId passed from the frontend
      const currentChatId = chatId;
      
      // Update trace with sessionId now that we have the chatId
      trace.update({
        sessionId: currentChatId,
      });
      
      // Send new chat ID to frontend if this is a new chat
      if (isNewChat) {
        dataStream.writeData({
          type: "NEW_CHAT_CREATED",
          chatId: currentChatId,
        });
      }
      
      // Generate title promise for new chats
      let titlePromise: Promise<string> | undefined;
      
      if (isNewChat) {
        titlePromise = generateChatTitle(messages);
      } else {
        titlePromise = Promise.resolve("");
      }

      // Create initial chat with user's message before streaming starts
      const initialChatSpan = trace.span({
        name: "db-upsert-initial-chat",
        input: { 
          chatId: currentChatId,
          messageCount: messages.length,
          isNewChat
        }
      });

      await upsertChat({
        userId: session.user.id,
        chatId: currentChatId,
        title: isNewChat ? "Generating..." : undefined,
        messages,
      });

      initialChatSpan.end({
        output: { chatCreated: true }
      });

      // Collect annotations during the agent loop
      const annotations: OurMessageAnnotation[] = [];

      // Wait for the result to be ready, then merge it into the data stream
      const result = await streamFromDeepSearch({
        messages,
        locationHints: requestHints,
        telemetry: {
          isEnabled: true,
          functionId: `agent`,
          metadata: {
            langfuseTraceId: trace.id,
          },
        },
        writeMessageAnnotation: (annotation) => {
          // Save the annotation in-memory
          annotations.push(annotation);
          // Send it to the client
          dataStream.writeMessageAnnotation(annotation as unknown as JSONValue);
        },
        onFinish: async (event) => {
          try {
            const responseMessages = event.response.messages;
            
            const updatedMessages = appendResponseMessages({
              messages,
              responseMessages,
            });
            
            // Add annotations to the last AI message
            if (annotations.length > 0 && updatedMessages.length > 0) {
              const lastMessage = updatedMessages[updatedMessages.length - 1];
              if (lastMessage && lastMessage.role === 'assistant') {
                // Add annotations to the message (will be serialized as JSON when saved to DB)
                const messageWithAnnotations = lastMessage as MessageWithAnnotations;
                messageWithAnnotations.annotations = annotations as unknown as JSONValue[];
              }
            }
            
            // Get the generated title if it was a new chat
            const generatedTitle = await titlePromise;
            
            // Save the complete conversation to the database
            const finalChatSpan = trace.span({
              name: "db-upsert-final-chat",
              input: { 
                chatId: currentChatId,
                generatedTitle,
                finalMessageCount: updatedMessages.length,
                annotationCount: annotations.length
              }
            });

            await upsertChat({
              userId: session.user.id,
              chatId: currentChatId,
              title: generatedTitle || undefined,
              messages: updatedMessages,
            });

            finalChatSpan.end({
              output: { chatUpdated: true }
            });
            
            // Flush langfuse trace
            await langfuse.flushAsync();
          } catch (error) {
            console.error('Error saving chat:', error);
          }
        },
      });

      result.mergeIntoDataStream(dataStream);
    },
    onError: (e) => {
      console.error(e);
      return "Oops, an error occured!";
    },
  });
}