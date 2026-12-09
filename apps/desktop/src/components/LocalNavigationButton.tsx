import { t } from "@shogi/i18n";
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
                    <AlertDialogTitle>{t("desktop.localNavigation.leaveTitle")}</AlertDialogTitle>
                    <AlertDialogDescription>
                        {t("desktop.localNavigation.leaveDescription", { label })}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>
                        {t("desktop.localNavigation.returnButton")}
                    </AlertDialogCancel>
                    <AlertDialogAction onClick={onNavigate}>
                        {t("desktop.localNavigation.leaveButton")}
                    </AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    );
}
