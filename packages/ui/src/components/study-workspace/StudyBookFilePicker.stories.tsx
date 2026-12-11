import type { Meta, StoryObj } from "@storybook/react-vite";
import { fn } from "storybook/test";
import { StudyBookFilePicker } from "./StudyImportForm";

const meta = {
    title: "研究ノート/定跡のファイルを選ぶ",
    component: StudyBookFilePicker,
    args: { onImport: fn(async () => {}) },
    decorators: [
        (Story) => (
            <div className="mx-auto max-w-[720px] p-4">
                <Story />
            </div>
        ),
    ],
} satisfies Meta<typeof StudyBookFilePicker>;

export default meta;
type Story = StoryObj<typeof meta>;

/** 研究ノートで開くものを選ぶ画面の「定跡」。 */
export const 定跡のタブ: Story = {};

/** ほかの作り方で研究ノートを用意している間。 */
export const 用意している間: Story = { args: { busy: true } };
