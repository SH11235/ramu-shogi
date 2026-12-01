import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@shogi/ui/components/alert-dialog";
import { Button } from "@shogi/ui/components/button";

export function LocalNavigationButton({
    label,
    confirmLeave,
    onNavigate,
}: {
    label: string;
    confirmLeave: boolean;
    onNavigate: () => void;
}) {
    const button = (
        <Button variant="outline" size="sm" onClick={confirmLeave ? undefined : onNavigate}>
            {label}
        </Button>
    );
    if (!confirmLeave) return button;
    return (
        <AlertDialog>
            <AlertDialogTrigger asChild>{button}</AlertDialogTrigger>
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>対局を離れますか？</AlertDialogTitle>
                    <AlertDialogDescription>
                        「{label}」に移ると、現在の対局と棋譜は残りません。
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>対局に戻る</AlertDialogCancel>
                    <AlertDialogAction onClick={onNavigate}>離れる</AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
