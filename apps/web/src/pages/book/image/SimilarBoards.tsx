import { SimilarCards } from "../similar/SimilarCards";
import { useSimilar } from "../similar/useSimilar";
import { useBookViewer } from "../viewer/context";

export function SimilarBoards({ board }: { board: string }) {
    const { book, state, view, actions } = useBookViewer();
    const search = useSimilar(book, { board });
    return (
        <SimilarCards
            search={search}
            indexing={state.indexing}
            flipped={view.flipped}
            onSelect={(index) => actions.openSimilar(search.found, index)}
        />
    );
}
