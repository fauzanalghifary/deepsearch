import { generateText } from "ai";
import type { Message } from "ai";
import { model } from "~/model";

export const generateChatTitle = async (
  messages: Message[],
): Promise<string> => {
  const { text } = await generateText({
    model,
    system: `You are a chat title generator.
      You will be given a chat history, and you will need to generate a title for the chat.
      The title should be a single sentence that captures the essence of the chat.
      The title should be no more than 50 characters.
      The title should be in the same language as the chat history.
      `,
    prompt: `Here is the chat history:

      ${messages.map((m) => {
        if (typeof m.content === 'string') {
          return m.content;
        }
        // Extract text from parts if using new format
        return m.parts?.map(part => part.type === 'text' ? part.text : '').join(' ') || '';
      }).join("\n")}
    `,
  });

  return text;
};