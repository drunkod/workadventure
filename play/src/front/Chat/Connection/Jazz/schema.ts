import type { ChatMessageContent, ChatMessageType } from "../ChatConnection";

export type JazzSchema = {
    create: (value: unknown, owner?: unknown) => unknown;
    subscribe: (
        id: string,
        resolve: unknown,
        callback: (value: JazzLoadedList | undefined) => void
    ) => (() => void) | { unsubscribe: () => void };
};

export type JazzLoadedItem = {
    $jazz: {
        id: string;
        owner: unknown;
        createdBy?: string;
        set: (key: string, value: unknown) => void;
        waitForSync?: (options?: unknown) => Promise<void>;
    };
    kind?: unknown;
    text?: unknown;
    senderId?: unknown;
    senderName?: unknown;
    authorAccountId?: unknown;
    createdAt?: unknown;
    image?: unknown;
    fileName?: unknown;
    migrationSourceRoomId?: unknown;
    migrationSourceMessageId?: unknown;
    migrationSourceImageId?: unknown;
    [key: string]: unknown;
};

export type JazzLoadedList = JazzLoadedItem[] & {
    $isLoaded: boolean;
    $jazz: {
        id: string;
        owner: unknown;
        push: (...items: JazzLoadedItem[]) => number;
        remove: (...indexes: number[]) => JazzLoadedItem[];
        waitForSync?: (options?: unknown) => Promise<void>;
    };
};

export type JazzSchemaCo = {
    map: (shape: Record<string, unknown>) => JazzSchema;
    list: (item: unknown) => JazzSchema;
    optional: (value: unknown) => unknown;
    plainText: () => unknown;
    image: () => unknown;
};

export type JazzSchemaZ = {
    string: () => { optional: () => unknown };
    number: () => unknown;
    enum: (values: string[]) => unknown;
};

export function createJazzSchemas(co: JazzSchemaCo, z: JazzSchemaZ): { messageSchema: JazzSchema; roomSchema: JazzSchema } {
    const messageSchema = co.map({
        kind: z.enum(["text", "image"]),
        text: co.plainText(),
        senderId: z.string(),
        senderName: z.string(),
        authorAccountId: z.string().optional(),
        createdAt: z.number(),
        image: co.optional(co.image()),
        fileName: z.string().optional(),
        migrationSourceRoomId: z.string().optional(),
        migrationSourceMessageId: z.string().optional(),
        migrationSourceImageId: z.string().optional(),
    });
    const roomSchema = co.list(messageSchema);
    return { messageSchema, roomSchema };
}

type JazzLoadedPlainTextLike = {
    $isLoaded: true;
    $jazz: {
        id: string;
    };
    toString: () => string;
    valueOf: () => unknown;
};

export function readJazzTextValue(value: unknown): string | undefined {
    if (typeof value === "string") {
        return value;
    }
    if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
        return String(value);
    }
    if (!value || typeof value !== "object") {
        return undefined;
    }

    const candidate = value as Partial<JazzLoadedPlainTextLike>;
    const jazz = candidate.$jazz;
    if (
        candidate.$isLoaded !== true ||
        !jazz ||
        typeof jazz !== "object" ||
        typeof jazz.id !== "string" ||
        typeof candidate.toString !== "function" ||
        typeof candidate.valueOf !== "function"
    ) {
        return undefined;
    }

    try {
        const primitive = candidate.valueOf();
        if (typeof primitive !== "string") {
            return undefined;
        }
        const text = candidate.toString();
        return typeof text === "string" ? text : undefined;
    } catch {
        return undefined;
    }
}

type JazzToChatMessageInput = {
    kind: unknown;
    text: unknown;
    imageUrl?: string;
};

export function mapJazzMessageToChatMessage(input: JazzToChatMessageInput): {
    type: ChatMessageType;
    content: ChatMessageContent;
} {
    const body = readJazzTextValue(input.text) ?? "";
    const isImageMessage = input.kind === "image" || (!!input.imageUrl && input.kind !== "text");
    if (isImageMessage && input.imageUrl) {
        return {
            type: "image",
            content: {
                body,
                url: input.imageUrl,
            },
        };
    }

    return {
        type: "text",
        content: {
            body,
            url: undefined,
        },
    };
}
