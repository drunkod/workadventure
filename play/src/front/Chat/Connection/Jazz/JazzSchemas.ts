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
});

export const JazzRoomDirectory = co.record(z.string(), JazzRoomDirectoryEntry);

export const JazzLegacyPointerClaim = co.map({
    schemaVersion: z.literal(1),
    legacyStorageKey: z.string(),
    worldKey: z.string(),
    roomId: z.string(),
    claimedAt: z.number(),
});

export const WorkAdventureJazzAccountRoot = co.map({
    roomDirectory: JazzRoomDirectory,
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
            account.$jazz.set(
                "root",
                WorkAdventureJazzAccountRoot.create(
                    {
                        roomDirectory,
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
    });

export type JazzRoomPermissionModel = "account-owned-v1" | "legacy-public-v0" | "explicit-existing-v1";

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
}
