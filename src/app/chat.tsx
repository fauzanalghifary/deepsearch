"use client";

import { useChat } from "@ai-sdk/react";
import type { Message } from "ai";
import { Loader2 } from "lucide-react";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { StickToBottom } from "use-stick-to-bottom";
import { ChatMessage } from "~/components/chat-message";
import { SignInModal } from "~/components/sign-in-modal";
import { isNewChatCreated } from "~/lib/chat-utils";
import type { OurMessageAnnotation } from "~/getNextAction.ts";

interface ChatProps {
  userName: string;
  isAuthenticated: boolean;
  chatId: string;
  isNewChat: boolean;
  initialMessages?: Message[];
}

export const ChatPage = ({ userName, isAuthenticated, chatId, isNewChat, initialMessages = [] }: ChatProps) => {
  const [showSignInModal, setShowSignInModal] = useState(false);
  const [rateLimitError, setRateLimitError] = useState<string | null>(null);
  const router = useRouter();
  
  const {
    messages,
    input,
    handleInputChange,
    handleSubmit,
    isLoading,
    error,
    data,
  } = useChat({
    initialMessages,
    body: {
      chatId,
      isNewChat,
    },
    onError: (error) => {
      if (error.message.includes('Rate limit exceeded')) {
        setRateLimitError('Rate limit exceeded. Please try again tomorrow.');
      } else {
        setRateLimitError(null);
      }
    },
    onFinish: () => {
      setRateLimitError(null);
    }
  });

  // Listen for new chat creation and redirect
  useEffect(() => {
    const lastDataItem = data?.[data.length - 1];

    if (
      lastDataItem &&
      isNewChatCreated(lastDataItem)
    ) {
      router.push(`?id=${lastDataItem.chatId}`);
    }
  }, [data, router]);

  return (
    <>
      <div className="flex flex-1 flex-col">
        <StickToBottom
          className="mx-auto w-full max-w-[65ch] flex-1 overflow-auto relative [&>div]:scrollbar-thin [&>div]:scrollbar-track-gray-800 [&>div]:scrollbar-thumb-gray-600 [&>div]:hover:scrollbar-thumb-gray-500"
          resize="smooth"
          initial="smooth"
          role="log"
          aria-label="Chat messages"
        >
          <StickToBottom.Content className="flex flex-col p-4">
            {messages.map((message, index) => {
              return (
                <ChatMessage
                  key={index}
                  parts={message.parts || []}
                  role={message.role}
                  userName={userName}
                  annotations={(message.annotations as unknown as OurMessageAnnotation[]) ?? []}
                />
              );
            })}
            
            {rateLimitError && (
              <div className="mb-6">
                <div className="rounded-lg p-4 bg-red-900/30 border border-red-700/50">
                  <div className="flex items-start gap-3">
                    <div className="text-red-400 text-sm">⚠️</div>
                    <div>
                      <p className="text-sm font-semibold text-red-300 mb-1">
                        Rate Limit Exceeded
                      </p>
                      <p className="text-sm text-red-200">
                        {rateLimitError}
                      </p>
                      <button
                        onClick={() => setRateLimitError(null)}
                        className="mt-2 text-xs text-red-300 hover:text-red-200 underline"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </StickToBottom.Content>
        </StickToBottom>

        <div className="border-t border-gray-700">
          <form
            onSubmit={(e) => {
              if (!isAuthenticated) {
                e.preventDefault();
                setShowSignInModal(true);
                return;
              }
              handleSubmit(e);
            }}
            className="mx-auto max-w-[65ch] p-4"
          >
            <div className="flex gap-2">
              <input
                value={input}
                onChange={handleInputChange}
                placeholder={rateLimitError ? "Rate limit exceeded" : "Say something..."}
                autoFocus
                aria-label="Chat input"
                className="flex-1 rounded border border-gray-700 bg-gray-800 p-2 text-gray-200 placeholder-gray-400 focus:border-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-400 disabled:opacity-50"
                disabled={isLoading || !!rateLimitError}
              />
              <button
                type="submit"
                disabled={isLoading || !!rateLimitError}
                className="rounded bg-gray-700 px-4 py-2 text-white hover:bg-gray-600 focus:border-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-400 disabled:opacity-50 disabled:hover:bg-gray-700"
              >
                {isLoading ? <Loader2 className="size-4 animate-spin" /> : "Send"}
              </button>
            </div>
          </form>
        </div>
      </div>

      <SignInModal 
        isOpen={showSignInModal} 
        onClose={() => setShowSignInModal(false)} 
      />
    </>
  );
};
