import { AvailabilityStatus } from "@workadventure/messages";
import { MapStore } from "@workadventure/store-utils";
import type { Readable, Writable } from "svelte/store";
import { derived, get, readable, writable } from "svelte/store";
import { localUserStore } from "../../../Connection/LocalUserStore";
import type {
    ChatConnectionInterface,
    ChatRoom,
    ChatRoomMembershipManagement,
    ChatUser,
    ConnectionStatus,
    CreateRoomOptions,
    RoomFolder,
} from "../ChatConnection";
import { JazzChatRoom } from "./JazzChatRoom";
import { JazzRuntime } from "./JazzRuntime";
import { resolveJazzSyncPolicy } from "./JazzSyncPolicy";

export interface JazzChatConnectionOptions {
    worldKey: string;
    defaultRoomName: string;
    syncMode?: string;
    syncPeer?: string;
    apiKey?: string;
    globalRoomId?: string;
}

function normalizeStorageKey(raw: string): string {
    return raw.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 120);
}

export class JazzChatConnection implements ChatConnectionInterface {
    readonly isJazz = true;
    private readonly runtime = new JazzRuntime();
    private readonly roomList = new MapStore<string, JazzChatRoom>();
    private readonly usersById = new Map<string, ChatUser>();
    private readonly directRoomsByUserId = new Map<string, JazzChatRoom>();
    private readonly legacyCurrentUserIds = new Set<string>();
    private readonly roomsStore = writable<JazzChatRoom[]>([]);
    private readonly directRoomsStore = writable<JazzChatRoom[]>([]);
    private readonly invitationStore = writable<JazzChatRoom[]>([]);
    private initAttempt: Promise<void> | undefined;

    private currentUserValue: ChatUser | undefined;

    get currentUser(): ChatUser {
        if (!this.currentUserValue) {
            throw new Error("Jazz current user is unavailable before initialization");
        }
        return this.currentUserValue;
    }

    connectionStatus: Writable<ConnectionStatus> = writable("CONNECTING");
    directRooms: Readable<ChatRoom[]> = this.directRoomsStore;
    rooms: Readable<(ChatRoom & ChatRoomMembershipManagement)[]> = this.roomsStore;
    invitations: Readable<ChatRoom[]> = this.invitationStore;
    folders: Readable<RoomFolder[]> = writable([]);
    roomCreationInProgress: Writable<boolean> = writable(false);
    isEncryptionRequiredAndNotSet: Readable<boolean> = writable(false);
    isGuest: Readable<boolean> = writable(false);
    directRoomsUsers: Writable<ChatUser[]> = writable([]);
    shouldRetrySendingEvents: Readable<boolean> = writable(false);
    nbUnreadRoomsMessages: Readable<number>;
    nbUnreadDirectRoomsMessages: Readable<number>;
    nbUnreadInvitationsMessages: Readable<number>;
    hasUnreadMessages: Readable<boolean>;

    constructor(private readonly options: JazzChatConnectionOptions) {
        const localUser = localUserStore.getLocalUser();
        const legacyChatId = localUserStore.getChatId();
        if (legacyChatId) this.legacyCurrentUserIds.add(legacyChatId);
        if (localUser?.uuid) this.legacyCurrentUserIds.add(localUser.uuid);

        this.nbUnreadRoomsMessages = derived(this.roomsStore, (rooms) =>
            rooms.reduce((sum, room) => sum + get(room.unreadNotificationCount), 0)
        );
        this.nbUnreadDirectRoomsMessages = derived(this.directRoomsStore, (rooms) =>
            rooms.reduce((sum, room) => sum + get(room.unreadNotificationCount), 0)
        );
        this.nbUnreadInvitationsMessages = derived(this.invitationStore, (rooms) =>
            rooms.reduce((sum, room) => sum + get(room.unreadNotificationCount), 0)
        );
        this.hasUnreadMessages = derived(
            [this.nbUnreadRoomsMessages, this.nbUnreadDirectRoomsMessages, this.nbUnreadInvitationsMessages],
            ([roomsUnread, directUnread, invitationUnread]) => roomsUnread + directUnread + invitationUnread > 0
        );
    }

    async init(): Promise<void> {
        if (this.initAttempt) return this.initAttempt;
        this.initAttempt = this.initialize();
        try {
            await this.initAttempt;
        } catch (error) {
            this.initAttempt = undefined;
            throw error;
        }
    }

    private async initialize(): Promise<void> {
        this.connectionStatus.set("CONNECTING");
        let room: JazzChatRoom | undefined;
        const abortController = new AbortController();
        try {
            const syncPolicy = resolveJazzSyncPolicy({
                mode: this.options.syncMode,
                peer: this.options.syncPeer,
                apiKey: this.options.apiKey,
            });
            await this.runtime.init({
                policy: syncPolicy,
            });

            this.currentUserValue = this.createCurrentUser(this.runtime.getAccountId());
            this.usersById.set(this.currentUser.chatId, this.currentUser);

            const roomRequest = {
                worldKey: this.options.worldKey,
                legacyStorageKey: `wa:jazz:main:${normalizeStorageKey(this.options.worldKey)}`,
                explicitRoomId: this.options.globalRoomId,
                roomName: this.options.defaultRoomName,
            };
            const resolvedRoom = await this.runtime.resolveWorldRoom(roomRequest);
            let availableRoom = resolvedRoom;
            if (resolvedRoom.status === "unmapped") {
                if (syncPolicy.mode !== "local") {
                    throw new Error(
                        `Jazz shared world ${this.options.worldKey} has no authoritative room mapping; configure an explicit shared room before enabling ${syncPolicy.mode} sync`
                    );
                }
                availableRoom = await this.runtime.provisionWorldRoom(roomRequest);
            }
            if (availableRoom.status !== "available") {
                throw new Error(`Jazz world ${this.options.worldKey} did not resolve to a room`);
            }
            if (syncPolicy.mode !== "local" && availableRoom.permissionModel !== "explicit-existing-v1") {
                throw new Error(
                    `Jazz shared world ${this.options.worldKey} resolved only to ${availableRoom.permissionModel}; an explicit shared room is required before enabling ${syncPolicy.mode} sync`
                );
            }

            room = new JazzChatRoom(
                this,
                this.runtime,
                availableRoom.roomId,
                this.options.defaultRoomName,
                "multiple"
            );
            let timeoutId: ReturnType<typeof setTimeout> | undefined;
            const timeout = new Promise<never>((_, reject) => {
                timeoutId = setTimeout(() => {
                    reject(new Error("Jazz main room readiness timed out after 5000 ms"));
                    abortController.abort();
                }, 5000);
            });
            try {
                await Promise.race([room.init(abortController.signal), timeout]);
            } finally {
                if (timeoutId !== undefined) clearTimeout(timeoutId);
            }
            this.roomList.set(room.id, room);
            this.roomsStore.set([room]);

            this.connectionStatus.set("ONLINE");
        } catch (error) {
            abortController.abort();
            this.connectionStatus.set("ON_ERROR");
            try {
                await room?.destroy();
            } catch {
                // Preserve the original initialization error; chat is already terminally unavailable.
            }
            throw error;
        }
    }

    createRoom(roomOptions: CreateRoomOptions): Promise<{ room_id: string }> {
        void roomOptions;
        return Promise.reject(new Error("Jazz local mode does not support creating rooms"));
    }

    createFolder(roomOptions: CreateRoomOptions): Promise<{ room_id: string }> {
        void roomOptions;
        return Promise.reject(new Error("Jazz local mode does not support creating folders"));
    }

    createDirectRoom(userChatId: string): Promise<(ChatRoom & ChatRoomMembershipManagement) | undefined> {
        void userChatId;
        return Promise.reject(new Error("Jazz local mode does not support direct rooms"));
    }

    getDirectRoomFor(userChatId: string): (ChatRoom & ChatRoomMembershipManagement) | undefined {
        return this.directRoomsByUserId.get(userChatId);
    }

    searchAccessibleRooms(searchText: string): Promise<{ id: string; name: string | undefined }[]> {
        void searchText;
        return Promise.reject(new Error("Jazz local mode does not support shared room discovery"));
    }

    async joinRoom(roomId: string): Promise<ChatRoom | undefined> {
        const room = this.roomList.get(roomId);
        if (!room) {
            throw new Error("Jazz local mode does not support joining rooms");
        }
        await room.joinRoom();
        return room;
    }

    async destroy(): Promise<void> {
        const allRooms = [...this.roomList.values()];
        await Promise.all(allRooms.map((room) => room.destroy()));
        this.roomList.clear();
        this.directRoomsByUserId.clear();
        this.roomsStore.set([]);
        this.directRoomsStore.set([]);
        this.invitationStore.set([]);
        this.runtime.destroy();
        this.connectionStatus.set("OFFLINE");
    }

    searchChatUsers(_searchText: string): Promise<{ id: string; name: string | undefined }[] | undefined> {
        return Promise.reject(new Error("Jazz local chat does not support user discovery"));
    }

    initEndToEndEncryption(): Promise<void> {
        return Promise.resolve();
    }

    clearListener(): void {
        // No-op for Jazz in phase 1.
    }

    isUserExist(address: string): Promise<boolean> {
        return Promise.resolve(this.usersById.has(address));
    }

    getRoomByID(roomId: string): ChatRoom {
        const room = this.roomList.get(roomId);
        if (!room) {
            throw new Error(`Room not found: ${roomId}`);
        }
        return room;
    }

    retrySendingEvents(): Promise<void> {
        return Promise.resolve();
    }

    isCurrentUserSender(chatId: string): boolean {
        return chatId === this.currentUser.chatId || this.legacyCurrentUserIds.has(chatId);
    }

    getOrCreateUser(chatId: string, username: string): ChatUser {
        const existing = this.usersById.get(chatId);
        if (existing) {
            return existing;
        }
        const user: ChatUser = {
            chatId,
            availabilityStatus: writable(AvailabilityStatus.ONLINE),
            username,
            pictureStore: readable(undefined),
            roomName: undefined,
            playUri: undefined,
            color: undefined,
            spaceUserId: undefined,
        };
        this.usersById.set(chatId, user);
        return user;
    }

    private updateDirectRoomsUsers(): void {
        const directUsers = Array.from(this.directRoomsByUserId.keys()).map((chatId) =>
            this.getOrCreateUser(chatId, chatId)
        );
        this.directRoomsUsers.set(directUsers);
    }

    private createCurrentUser(jazzAccountId: string): ChatUser {
        const localUser = localUserStore.getLocalUser();
        const username = localUserStore.getName() ?? localUser?.email ?? "Anonymous";
        return {
            chatId: jazzAccountId,
            uuid: localUser?.uuid,
            availabilityStatus: writable(AvailabilityStatus.ONLINE),
            username,
            pictureStore: readable(undefined),
            roomName: undefined,
            playUri: undefined,
            color: undefined,
            spaceUserId: undefined,
        };
    }
}
