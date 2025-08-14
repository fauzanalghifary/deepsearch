import { evalite } from "evalite";
import { askDeepSearch } from "~/deep-search";
import { Factuality } from "~/scorers/factuality";
import { AnswerRelevancy } from "~/scorers/answer-relevancy";
import type { Message } from "ai";
import { devData } from "./dev";
import { ciData } from "./ci";
import { regressionData } from "./regression";

const getEvalData = () => {
  const evalDataset = process.env.EVAL_DATASET ?? "dev";
  const data = [...devData];

  if (evalDataset === "ci") {
    data.push(...ciData);
  } else if (evalDataset === "regression") {
    data.push(...ciData, ...regressionData);
  }

  return data;
};

evalite("Deep Search Eval", {
  data: () => getEvalData(),
  task: async (input) => {
    const message: Message[] = [{
      id: "1",
      role: "user",
      content: input,
    }];
    return askDeepSearch(message);
  },
  scorers: [
    {
      name: "Contains Links",
      description:
        "Checks if the output contains any markdown links.",
      scorer: ({ output }) => {
        const containsLinks = /\[.*?]\(.*?\)/.test(output);

        return containsLinks ? 1 : 0;
      },
    },
    Factuality,
    AnswerRelevancy,
  ],
});
