import ReactMarkdown, { type Components } from "react-markdown";
import type { Message } from "ai";
import { SearchIcon, LinkIcon } from "lucide-react";
import { useState } from "react";
import type { OurMessageAnnotation } from "~/getNextAction";

export type MessagePart = NonNullable<Message["parts"]>[number];

interface ChatMessageProps {
  parts: MessagePart[];
  role: string;
  userName: string;
  annotations?: OurMessageAnnotation[];
}

const components: Components = {
  // Override default elements with custom styling
  p: ({ children }) => <p className="mb-4 first:mt-0 last:mb-0">{children}</p>,
  ul: ({ children }) => <ul className="mb-4 list-disc pl-4">{children}</ul>,
  ol: ({ children }) => <ol className="mb-4 list-decimal pl-4">{children}</ol>,
  li: ({ children }) => <li className="mb-1">{children}</li>,
  code: ({ className, children, ...props }) => (
    <code className={`${className ?? ""}`} {...props}>
      {children}
    </code>
  ),
  pre: ({ children }) => (
    <pre className="mb-4 overflow-x-auto rounded-lg bg-gray-700 p-4">
      {children}
    </pre>
  ),
  a: ({ children, ...props }) => (
    <a
      className="text-blue-400 underline"
      target="_blank"
      rel="noopener noreferrer"
      {...props}
    >
      {children}
    </a>
  ),
};

const Markdown = ({ children }: { children: string }) => {
  return <ReactMarkdown components={components}>{children}</ReactMarkdown>;
};

const ToolInvocationComponent = ({ part }: { part: MessagePart }) => {
  if (part.type !== "tool-invocation") return null;

  const { toolInvocation } = part;

  if (toolInvocation.state === "partial-call") {
    return (
      <div className="mb-3 rounded-md bg-blue-900/30 p-3 border border-blue-800/50">
        <div className="text-sm text-blue-300">
          🔧 Calling {toolInvocation.toolName}...
        </div>
      </div>
    );
  }

  if (toolInvocation.state === "call") {
    return (
      <div className="mb-3 rounded-md bg-yellow-900/30 p-3 border border-yellow-800/50">
        <div className="text-sm text-yellow-300 mb-2">
          🔧 {toolInvocation.toolName}
        </div>
        <div className="text-xs text-gray-400">
          <pre className="whitespace-pre-wrap">
            {JSON.stringify(toolInvocation.args, null, 2)}
          </pre>
        </div>
      </div>
    );
  }

  if (toolInvocation.state === "result") {
    return (
      <div className="mb-3 rounded-md bg-green-900/30 p-3 border border-green-800/50">
        <div className="text-sm text-green-300 mb-2">
          ✅ {toolInvocation.toolName} completed
        </div>
        <div className="text-xs text-gray-400">
          <div className="mb-2">
            <strong>Input:</strong>
            <pre className="mt-1 whitespace-pre-wrap">
              {JSON.stringify(toolInvocation.args, null, 2)}
            </pre>
          </div>
          <div>
            <strong>Result:</strong>
            <pre className="mt-1 whitespace-pre-wrap">
              {JSON.stringify(toolInvocation.result, null, 2)}
            </pre>
          </div>
        </div>
      </div>
    );
  }

  return null;
};

export const ReasoningSteps = ({
  annotations,
}: {
  annotations: OurMessageAnnotation[];
}) => {
  const [openStep, setOpenStep] = useState<
    number | null
  >(null);

  if (annotations.length === 0) return null;

  return (
    <div className="mb-4 w-full">
      <ul className="space-y-1">
        {annotations.map((annotation, index) => {
          const isOpen = openStep === index;
          return (
            <li key={index} className="relative">
              <button
                onClick={() =>
                  setOpenStep(isOpen ? null : index)
                }
                className={`min-w-34 flex w-full flex-shrink-0 items-center rounded px-2 py-1 text-left text-sm transition-colors ${
                  isOpen
                    ? "bg-gray-700 text-gray-200"
                    : "text-gray-400 hover:bg-gray-800 hover:text-gray-300"
                }`}
              >
                <span
                  className={`z-10 mr-3 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full border-2 border-gray-500 text-xs font-bold ${
                    isOpen
                      ? "border-blue-400 text-white"
                      : "bg-gray-800 text-gray-300"
                  }`}
                >
                  {index + 1}
                </span>
                {annotation.type === "NEW_ACTION" 
                  ? annotation.action.title 
                  : annotation.type === "SOURCES" 
                    ? `Found ${annotation.sources.length} sources`
                    : "Unknown annotation"}
              </button>
              <div
                className={`${isOpen ? "mt-1" : "hidden"}`}
              >
                {isOpen && annotation.type === "NEW_ACTION" && (
                  <div className="px-2 py-1">
                    <div className="text-sm italic text-gray-400">
                      <Markdown>
                        {annotation.action.reasoning}
                      </Markdown>
                    </div>
                    {/* Display feedback if available */}
                    {annotation.action.feedback && (
                      <div className="mt-3 rounded bg-gray-800 p-3">
                        <div className="mb-1 text-xs font-semibold text-gray-300 uppercase tracking-wide">
                          Evaluator Feedback
                        </div>
                        <div className="text-sm text-gray-300">
                          <Markdown>
                            {annotation.action.feedback}
                          </Markdown>
                        </div>
                      </div>
                    )}
                    
                    {annotation.action.type ===
                      "search" && (
                      <>
                        <div className="mt-2 flex items-center gap-2 text-sm text-gray-400">
                          <SearchIcon className="size-4" />
                          <span>
                            {annotation.action.query}
                          </span>
                        </div>
                        {annotation.action.type === "search" && annotation.action.urls && (
                          <div className="mt-2 flex items-center gap-2 text-sm text-gray-400">
                            <LinkIcon className="size-4" />
                            <span>
                              {(annotation.action).urls
                                .map(
                                  (url: string) =>
                                    new URL(url).hostname,
                                )
                                .join(", ")}
                            </span>
                          </div>
                        )}
                      </>
                    )}
                    {annotation.action.type ===
                      "continue" && (
                      <div className="mt-2 flex items-center gap-2 text-sm text-yellow-400">
                        <SearchIcon className="size-4" />
                        <span>
                          Planning research queries...
                        </span>
                      </div>
                    )}
                    {annotation.action.type ===
                      "answer" && (
                      <div className="mt-2 flex items-center gap-2 text-sm text-green-400">
                        <span className="size-4">✓</span>
                        <span>
                          Ready to provide answer
                        </span>
                      </div>
                    )}
                  </div>
                )}
                {isOpen && annotation.type === "SOURCES" && (
                  <div className="px-2 py-1">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 mt-2">
                      {(annotation as Extract<OurMessageAnnotation, { type: "SOURCES" }>).sources.map((source, sourceIndex) => (
                        <a
                          key={sourceIndex}
                          href={source.link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block p-3 bg-gray-800 hover:bg-gray-700 rounded-lg border border-gray-600 hover:border-gray-500 transition-colors group"
                        >
                          <div className="flex items-start gap-3">
                            <div className="flex-shrink-0">
                              {source.favicon ? (
                                <img
                                  src={source.favicon}
                                  alt=""
                                  className="w-4 h-4 rounded"
                                  onError={(e) => {
                                    e.currentTarget.style.display = 'none';
                                  }}
                                />
                              ) : (
                                <div className="w-4 h-4 bg-gray-600 rounded"></div>
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <h4 className="text-sm font-medium text-gray-200 group-hover:text-white line-clamp-2 mb-1">
                                {source.title}
                              </h4>
                              <p className="text-xs text-gray-400 line-clamp-2 mb-2">
                                {source.snippet}
                              </p>
                              <div className="text-xs text-gray-500 truncate">
                                {new URL(source.link).hostname}
                              </div>
                            </div>
                          </div>
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export const ChatMessage = ({ parts, role, userName, annotations = [] }: ChatMessageProps) => {
  const isAI = role === "assistant";

  return (
    <div className="mb-6">
      <div
        className={`rounded-lg p-4 ${
          isAI ? "bg-gray-800 text-gray-300" : "bg-gray-900 text-gray-300"
        }`}
      >
        <p className="mb-2 text-sm font-semibold text-gray-400">
          {isAI ? "AI" : userName}
        </p>

        {isAI && <ReasoningSteps annotations={annotations} />}

        {/* Display token usage below reasoning steps */}
        {isAI && annotations.some(a => a.type === "TOKEN_USAGE") && (
          <div className="mb-3">
            {annotations.filter((a): a is Extract<OurMessageAnnotation, { type: "TOKEN_USAGE" }> => a.type === "TOKEN_USAGE").map((annotation, index) => (
              <div key={index} className="text-xs text-gray-500">
                Tokens: {annotation.totalTokens.toLocaleString()}
              </div>
            ))}
          </div>
        )}

        <div className="prose prose-invert max-w-none">
          {parts?.map((part, index) => {
            if (part.type === "text") {
              return <Markdown key={index}>{part.text}</Markdown>;
            }
            if (part.type === "tool-invocation") {
              return <ToolInvocationComponent key={index} part={part} />;
            }
            return null;
          })}
        </div>
      </div>
    </div>
  );
};
