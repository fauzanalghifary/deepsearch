import { eq, desc, and } from "drizzle-orm";
import type { Message } from "ai";
import { db } from "~/server/db";
import { chats, messages } from "~/server/db/schema";

export const upsertChat = async (opts: {
  userId: string;
  chatId: string;
  title?: string;
  messages: Message[];
}) => {
  const { userId, chatId, title, messages: messageList } = opts;

  return await db.transaction(async (tx) => {
    // Check if chat exists and belongs to user
    const existingChat = await tx
      .select()
      .from(chats)
      .where(eq(chats.id, chatId))
      .limit(1);

    if (existingChat.length > 0 && existingChat[0]!.userId !== userId) {
      throw new Error("Chat does not belong to the logged in user");
    }

    // Upsert the chat
    // If no title provided, keep existing title for updates or use "New Chat" for inserts
    let finalTitle = title;
    if (!finalTitle) {
      if (existingChat.length > 0) {
        finalTitle = existingChat[0]!.title;
      } else {
        finalTitle = "New Chat";
      }
    }

    await tx
      .insert(chats)
      .values({
        id: chatId,
        userId,
        title: finalTitle,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: chats.id,
        set: {
          title: finalTitle,
          updatedAt: new Date(),
        },
      });

    // Delete existing messages for this chat
    await tx.delete(messages).where(eq(messages.chatId, chatId));

    // Insert new messages
    if (messageList.length > 0) {
      await tx.insert(messages).values(
        messageList.map((message, index) => ({
          chatId,
          role: message.role,
          parts: message.parts,
          annotations: message.annotations || null,
          order: index,
        }))
      );
    }

    return { chatId };
  });
};

export const getChat = async (opts: { userId: string; chatId: string }) => {
  const { userId, chatId } = opts;

  const chat = await db
    .select()
    .from(chats)
    .where(and(eq(chats.id, chatId), eq(chats.userId, userId)))
    .limit(1);

  if (chat.length === 0) {
    return null;
  }

  const chatMessages = await db
    .select()
    .from(messages)
    .where(eq(messages.chatId, chatId))
    .orderBy(messages.order);

  return {
    ...chat[0]!,
    messages: chatMessages.map((msg) => ({
      id: msg.id,
      role: msg.role,
      parts: msg.parts,
      annotations: msg.annotations,
    })),
  };
};

export const getChats = async (opts: { userId: string }) => {
  const { userId } = opts;

  const userChats = await db
    .select({
      id: chats.id,
      title: chats.title,
      createdAt: chats.createdAt,
      updatedAt: chats.updatedAt,
    })
    .from(chats)
    .where(eq(chats.userId, userId))
    .orderBy(desc(chats.updatedAt));

  return userChats;
};