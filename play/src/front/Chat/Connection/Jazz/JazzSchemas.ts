import { co, z } from "jazz-tools";

export const JazzRoomDirectoryEntry = co.map({
    schemaVersion: z.literal(1),
    worldKeyVersion: z.literal(1),
    worldKey: z.string(),
    roomId: z.string(),
    roomName: z.optional(z.string()),
    permissionModel: z.enum(["account-owned-v1", "legacy-public-v0", "explicit-existing-v1"]),
    createdAt: z.number(),
    updatedAt: z.number(),
    legacyStorageKey: z.optional(z.string()),
    previousRoomId: z.optional(z.string()),
    migrationTransitionId: z.optional(z.string()),
    migratedAt: z.optional(z.number()),
});

export const JazzRoomDirectory = co.record(z.string(), JazzRoomDirectoryEntry);

export const JazzLegacyPointerClaim = co.map({
    schemaVersion: z.literal(1),
    legacyStorageKey: z.string(),
    worldKey: z.string(),
    roomId: z.string(),
    claimedAt: z.number(),
});

export const JazzRoomTransition = co.map({
    schemaVersion: z.literal(1),
    worldKeyVersion: z.literal(1),
    worldKey: z.string(),
    sourceRoomId: z.string(),
    targetRoomId: z.string(),
    sourcePermissionModel: z.enum(["account-owned-v1", "legacy-public-v0"]),
    state: z.enum(["copying", "completed"]),
    startedAt: z.number(),
    updatedAt: z.number(),
    completedAt: z.optional(z.number()),
});

export const JazzRoomTransitions = co.record(z.string(), JazzRoomTransition);

export const WorkAdventureJazzAccountRoot = co.map({
    roomDirectory: JazzRoomDirectory,
    roomTransitions: JazzRoomTransitions,
});

export const WorkAdventureJazzAccount = co
    .account({
        profile: co.profile(),
        root: WorkAdventureJazzAccountRoot,
    })
    // eslint-disable-next-line @typescript-eslint/no-misused-promises -- Jazz context managers await account migrations.
    .withMigration(async (account) => {
        if (!account.$jazz.has("root")) {
            const roomDirectory = JazzRoomDirectory.create({}, { owner: account });
            const roomTransitions = JazzRoomTransitions.create({}, { owner: account });
            account.$jazz.set(
                "root",
                WorkAdventureJazzAccountRoot.create(
                    {
                        roomDirectory,
                        roomTransitions,
                    },
                    { owner: account }
                )
            );
            return;
        }

        const loadedAccount = await account.$jazz.ensureLoaded({
            resolve: {
                root: true,
            },
        });
        if (!loadedAccount.root.$jazz.has("roomDirectory")) {
            loadedAccount.root.$jazz.set("roomDirectory", JazzRoomDirectory.create({}, { owner: account }));
        }
        if (!loadedAccount.root.$jazz.has("roomTransitions")) {
            loadedAccount.root.$jazz.set("roomTransitions", JazzRoomTransitions.create({}, { owner: account }));
        }
    });

export type JazzRoomPermissionModel = "account-owned-v1" | "legacy-public-v0" | "explicit-existing-v1";
export type JazzLocalRoomPermissionModel = Exclude<JazzRoomPermissionModel, "explicit-existing-v1">;
export type JazzRoomTransitionState = "copying" | "completed";

export interface JazzRoomDirectoryEntryData {
    schemaVersion: 1;
    worldKeyVersion: 1;
    worldKey: string;
    roomId: string;
    roomName?: string;
    permissionModel: JazzRoomPermissionModel;
    createdAt: number;
    updatedAt: number;
    legacyStorageKey?: string;
    previousRoomId?: string;
    migrationTransitionId?: string;
    migratedAt?: number;
}

export interface JazzRoomTransitionData {
    schemaVersion: 1;
    worldKeyVersion: 1;
    worldKey: string;
    sourceRoomId: string;
    targetRoomId: string;
    sourcePermissionModel: JazzLocalRoomPermissionModel;
    state: JazzRoomTransitionState;
    startedAt: number;
    updatedAt: number;
    completedAt?: number;
}
