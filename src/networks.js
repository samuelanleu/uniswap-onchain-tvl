/**
 * Supported networks: a public RPC endpoint (PublicNode) and the Uniswap v4
 * StateView and PositionManager deployments. Pass your own `rpc` for heavy use
 * or for reads at past blocks (that needs an archive node).
 */
export const NETWORKS = {
    ethereum: {
        name: "Ethereum", native: "ETH",
        rpc: "https://ethereum-rpc.publicnode.com",
        stateView: "0x7ffe42c4a5deea5b0fec41c94c136cf115597227",
        positionManager: "0xbd216513d74c8cf14cf4747e6aaa6420ff64ee9e",
    },
    arbitrum: {
        name: "Arbitrum", native: "ETH",
        rpc: "https://arbitrum-one-rpc.publicnode.com",
        stateView: "0x76fd297e2d437cd7f76d50f01afe6160f86e9990",
        positionManager: "0xd88f38f930b7952f2db2432cb002e7abbf3dd869",
    },
    optimism: {
        name: "Optimism", native: "ETH",
        rpc: "https://optimism-rpc.publicnode.com",
        stateView: "0xc18a3169788f4f75a170290584eca6395c75ecdb",
        positionManager: "0x3c3ea4b57a46241e54610e5f022e5c45859a1017",
    },
    base: {
        name: "Base", native: "ETH",
        rpc: "https://base-rpc.publicnode.com",
        stateView: "0xa3c0c9b65bad0b08107aa264b0f3db444b867a71",
        positionManager: "0x7c5f5a4bbd8fd63184577525326123b519429bdc",
    },
    polygon: {
        name: "Polygon", native: "POL",
        rpc: "https://polygon-bor-rpc.publicnode.com",
        stateView: "0x5ea1bd7974c8a611cbab0bdcafcb1d9cc9b3ba5a",
        positionManager: "0x1ec2ebf4f37e7363fdfe3551602425af0b3ceef9",
    },
    bnb: {
        name: "BNB Chain", native: "BNB",
        rpc: "https://bsc-rpc.publicnode.com",
        stateView: "0xd13dd3d6e93f276fafc9db9e6bb47c1180aee0c4",
        positionManager: "0x7a4a5c919ae2541aed11041a1aeee68f1287f95b",
    },
    avalanche: {
        name: "Avalanche", native: "AVAX",
        rpc: "https://avalanche-c-chain-rpc.publicnode.com",
        stateView: "0xc3c9e198c735a4b97e3e683f391ccbdd60b69286",
        positionManager: "0xb74b1f14d2754acfcbbe1a221023a5cf50ab8acd",
    },
    unichain: {
        name: "Unichain", native: "ETH",
        rpc: "https://unichain-rpc.publicnode.com",
        stateView: "0x86e8631a016f9068c3f085faf484ee3f5fdee8f2",
        positionManager: "0x4529a01c7a0410167c5740c487a8de60232617bf",
    },
};

export function network(key) {
    const n = NETWORKS[String(key).toLowerCase()];
    if (!n) throw new Error(`unknown network "${key}"; use one of: ${Object.keys(NETWORKS).join(", ")}`);
    return n;
}
