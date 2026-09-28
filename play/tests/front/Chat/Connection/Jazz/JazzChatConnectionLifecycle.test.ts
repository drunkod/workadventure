import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { get } from "svelte/store";

const mocks = vi.hoisted(() => ({
    runtimeInit: vi.fn(),
    getAccountId: vi.fn(),
    resolveWorldRoom: vi.fn(),
    provisionWorldRoom: vi.fn(),
    subscribeRoom: vi.fn(),
    runtimeDestroy: vi.fn(),
    unsubscribe: vi.fn(),
}));

vi.mock("../../../../../src/front/Connection/LocalUserStore", () => ({
    localUserStore: {
        getLocalUser: () => ({ uuid: "wa-user-1", email: "wa@example.test" }),
        getChatId: () => "test-chat-id",
        getName: () => "Test User",
    },
}));

vi.mock("../../../../../src/front/Chat/Connection/Jazz/JazzRuntime", () => ({
    JazzRuntime: class {
        init(config: unknown) {
            return mocks.runtimeInit(config);
        }

        getAccountId() {
            return mocks.getAccountId();
        }

        resolveWorldRoom(request: unknown) {
            return mocks.resolveWorldRoom(request);
        }

        provisionWorldRoom(request: unknown) {
            return mocks.provisionWorldRoom(request);
        }

        subscribeRoom(roomId: string, callback: (room: unknown) => void) {
            return mocks.subscribeRoom(roomId, callback);
        }

        destroy() {
            mocks.runtimeDestroy();
        }
    },
}));

import { JazzChatConnection } from "../../../../../src/front/Chat/Connection/Jazz/JazzChatConnection";

function loadedRoom() {
    return Object.assign([], {
        $isLoaded: true,
        $jazz: {
            id: "main-room",
            owner: {},
            push: vi.fn(),
            remove: vi.fn(),
        },
    });
}

function unloadedRoom() {
    return Object.assign([], {
        $isLoaded: false,
        $jazz: {
            id: "main-room",
            owner: {},
            push: vi.fn(),
            remove: vi.fn(),
        },
    });
}

function createConnection(
    overrides: Partial<ConstructorParameters<typeof JazzChatConnection>[0]> = {}
) {
    return new JazzChatConnection({
        worldKey: "http://play.workadventure.localhost/_/test/world",
        defaultRoomName: "Main",
        syncMode: "local",
        ...overrides,
    });
}

describe("JazzChatConnection lifecycle", () => {
    beforeEach(() => {
        vi.useRealTimers();
        mocks.runtimeInit.mockReset().mockResolvedValue(undefined);
        mocks.getAccountId.mockReset().mockReturnValue("jazz-account-1");
        mocks.resolveWorldRoom
            .mockReset()
            .mockResolvedValue({
                status: "available",
                roomId: "main-room",
                source: "directory",
                permissionModel: "account-owned-v1",
            });
        mocks.provisionWorldRoom
            .mockReset()
            .mockResolvedValue({
                status: "available",
                roomId: "main-room",
                source: "provisioned",
                permissionModel: "account-owned-v1",
            });
        mocks.unsubscribe.mockReset();
        mocks.runtimeDestroy.mockReset();
        mocks.subscribeRoom.mockReset().mockImplementation((_roomId, callback) => {
            queueMicrotask(() => callback(loadedRoom()));
            return mocks.unsubscribe;
        });
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("shares one in-flight initialization and remains idempotent after readiness", async () => {
        const connection = createConnection();

        const first = connection.init();
        const second = connection.init();
        await Promise.all([first, second]);

        expect(mocks.runtimeInit).toHaveBeenCalledTimes(1);
        expect(mocks.resolveWorldRoom).toHaveBeenCalledTimes(1);
        expect(mocks.subscribeRoom).toHaveBeenCalledTimes(1);
        expect(get(connection.connectionStatus)).toBe("ONLINE");

        await connection.init();
        expect(mocks.runtimeInit).toHaveBeenCalledTimes(1);
        expect(mocks.subscribeRoom).toHaveBeenCalledTimes(1);
    });

    it("uses the persisted Jazz account id as the current chat identity and preserves the WorkAdventure UUID separately", async () => {
        const connection = createConnection();

        await connection.init();

        expect(connection.currentUser.chatId).toBe("jazz-account-1");
        expect(connection.currentUser.uuid).toBe("wa-user-1");
        expect(connection.currentUser.username).toBe("Test User");
    });

    it("keeps previous local chat identities as presentation aliases only", async () => {
        const connection = createConnection();

        await connection.init();

        expect(connection.isCurrentUserSender("jazz-account-1")).toBe(true);
        expect(connection.isCurrentUserSender("test-chat-id")).toBe(true);
        expect(connection.isCurrentUserSender("wa-user-1")).toBe(true);
        expect(connection.isCurrentUserSender("someone-else")).toBe(false);
    });

    it("provisions only after room resolution reports the world as unmapped in local mode", async () => {
        mocks.resolveWorldRoom.mockResolvedValueOnce({ status: "unmapped" });
        const connection = createConnection();

        await connection.init();

        expect(mocks.resolveWorldRoom).toHaveBeenCalledWith({
            worldKey: "http://play.workadventure.localhost/_/test/world",
            legacyStorageKey: "wa:jazz:main:http___play_workadventure_localhost___test_world",
            explicitRoomId: undefined,
            roomName: "Main",
        });
        expect(mocks.provisionWorldRoom).toHaveBeenCalledTimes(1);
        expect(mocks.subscribeRoom).toHaveBeenCalledWith("main-room", expect.any(Function));
    });

    it("refuses private first-room provisioning when peer sync has no authoritative world mapping", async () => {
        mocks.resolveWorldRoom.mockResolvedValueOnce({ status: "unmapped" });
        const connection = createConnection({
            syncMode: "peer",
            syncPeer: "ws://localhost:9000",
        });

        await expect(connection.init()).rejects.toThrow("has no authoritative room mapping");

        expect(mocks.provisionWorldRoom).not.toHaveBeenCalled();
        expect(mocks.subscribeRoom).not.toHaveBeenCalled();
        expect(get(connection.connectionStatus)).toBe("ON_ERROR");
    });

    it("rejects account-private directory mappings when peer sync is enabled", async () => {
        mocks.resolveWorldRoom.mockResolvedValueOnce({
            status: "available",
            roomId: "local-private-room",
            source: "directory",
            permissionModel: "account-owned-v1",
        });
        const connection = createConnection({
            syncMode: "peer",
            syncPeer: "ws://localhost:9000",
        });

        await expect(connection.init()).rejects.toThrow("an explicit shared room is required");

        expect(mocks.provisionWorldRoom).not.toHaveBeenCalled();
        expect(mocks.subscribeRoom).not.toHaveBeenCalled();
    });

    it("accepts an explicitly shared room mapping when peer sync is enabled", async () => {
        mocks.resolveWorldRoom.mockResolvedValueOnce({
            status: "available",
            roomId: "shared-room",
            source: "explicit",
            permissionModel: "explicit-existing-v1",
        });
        const connection = createConnection({
            syncMode: "peer",
            syncPeer: "ws://localhost:9000",
            globalRoomId: "shared-room",
        });

        await expect(connection.init()).resolves.toBeUndefined();

        expect(mocks.provisionWorldRoom).not.toHaveBeenCalled();
        expect(mocks.subscribeRoom).toHaveBeenCalledWith("shared-room", expect.any(Function));
        expect(get(connection.connectionStatus)).toBe("ONLINE");
    });

    it("does not report ONLINE until the real room subscription is loaded and usable", async () => {
        let callback!: (room: unknown) => void;
        mocks.subscribeRoom.mockImplementation((_roomId, next) => {
            callback = next;
            return mocks.unsubscribe;
        });

        const connection = createConnection();
        let settled = false;
        const init = connection.init().then(() => {
            settled = true;
        });

        await vi.waitFor(() => expect(mocks.subscribeRoom).toHaveBeenCalledTimes(1));
        callback(undefined);
        callback(unloadedRoom());
        await Promise.resolve();

        expect(settled).toBe(false);
        expect(get(connection.connectionStatus)).toBe("CONNECTING");

        callback(loadedRoom());
        await init;

        expect(settled).toBe(true);
        expect(get(connection.connectionStatus)).toBe("ONLINE");
    });

    it("times out at 5000 ms, aborts readiness, and fences a late loaded callback", async () => {
        vi.useFakeTimers();
        let callback!: (room: unknown) => void;
        mocks.subscribeRoom.mockImplementation((_roomId, next) => {
            callback = next;
            return mocks.unsubscribe;
        });

        const connection = createConnection();
        const init = connection.init();
        const rejection = expect(init).rejects.toThrow("Jazz main room readiness timed out after 5000 ms");

        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
        expect(mocks.subscribeRoom).toHaveBeenCalledTimes(1);

        await vi.advanceTimersByTimeAsync(5000);
        await rejection;

        expect(get(connection.connectionStatus)).toBe("ON_ERROR");
        expect(mocks.unsubscribe).toHaveBeenCalledTimes(1);

        callback(loadedRoom());
        await Promise.resolve();
        expect(get(connection.connectionStatus)).toBe("ON_ERROR");
        expect(vi.getTimerCount()).toBe(0);
    });

    it("clears the readiness timer after successful initialization", async () => {
        vi.useFakeTimers();
        const connection = createConnection();

        const init = connection.init();
        vi.runAllTicks();
        await init;

        expect(get(connection.connectionStatus)).toBe("ONLINE");
        expect(vi.getTimerCount()).toBe(0);
    });

    it("clears only a failed connection attempt so an equivalent retry can succeed", async () => {
        mocks.resolveWorldRoom
            .mockRejectedValueOnce(new Error("directory read denied"))
            .mockResolvedValueOnce({
                status: "available",
                roomId: "main-room",
                source: "directory",
                permissionModel: "account-owned-v1",
            });
        const connection = createConnection();

        await expect(connection.init()).rejects.toThrow("directory read denied");
        expect(get(connection.connectionStatus)).toBe("ON_ERROR");

        await expect(connection.init()).resolves.toBeUndefined();
        expect(get(connection.connectionStatus)).toBe("ONLINE");
        expect(mocks.runtimeInit).toHaveBeenCalledTimes(2);
        expect(mocks.resolveWorldRoom).toHaveBeenCalledTimes(2);
        expect(mocks.subscribeRoom).toHaveBeenCalledTimes(1);
    });
});
