import { KIFU_NAV_STEP_TEN } from "../components/KifuNavigationToolbar";
import { useNavigation } from "../contexts/NavigationContext";

/** 棋譜の手送りの行（KifuNavigationToolbar）に渡す、いまの手数と操作。 */
export function useToolbarNavigation() {
    const { navigationState, navigationHandlers, selectedBranchNodeId } = useNavigation();
    const branchNodeId = selectedBranchNodeId ?? undefined;
    return {
        currentPly: navigationState.currentPly,
        totalPly: navigationState.totalPly,
        onBack: navigationHandlers.goBack,
        onForward: () => navigationHandlers.goForward(branchNodeId),
        onToStart: navigationHandlers.goToStart,
        onToEnd: navigationHandlers.goToEnd,
        onBackTen: () => navigationHandlers.goBackBy(KIFU_NAV_STEP_TEN),
        onForwardTen: () => navigationHandlers.goForwardBy(KIFU_NAV_STEP_TEN, branchNodeId),
        isRewound: navigationState.isRewound,
        canGoForward: navigationState.canGoForward,
        branchInfo: navigationState.hasBranches
            ? {
                  hasBranches: true,
                  currentIndex: navigationState.currentBranchIndex,
                  count: navigationState.branchCount,
                  onSwitch: navigationHandlers.switchBranch,
                  onPromoteToMain: navigationHandlers.promoteCurrentLine,
              }
            : undefined,
    };
}
