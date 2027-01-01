import leave from "../../test/fixtures/workflow.mmd?raw";

export const EXAMPLES: [name: string, text: string][] = [
  ["New workflow", `flowchart LR
  subgraph lane1["Person or team"]
    n1(["Start"])
  end
`],
  ["Leave request", leave],
  ["Order submission", `---
title: Order submission
---
flowchart LR
  subgraph lane1["Customer"]
    n1(["Start"])
    n2["Submit order"]
    n3["Read why it was refused"]
  end
  subgraph lane2["Order service"]
    n4{"Order valid?"}
    n5[("Orders")]
  end
  subgraph lane3["Warehouse"]
    n6["Pack and ship"]
    n7(["End"])
  end
  n1 --> n2
  n2 --> n4
  n4 -->|"yes"| n5
  n4 -->|"no"| n3
  n5 --> n6
  n6 --> n7
`],
  ["Fix and retry", `---
title: Fix and retry
---
flowchart LR
  subgraph lane1["Developer"]
    n1(["Start"])
    n2["Write the change"]
  end
  subgraph lane2["Reviewer"]
    n3{"Good to merge?"}
    n4["Merge"]
    n5(["End"])
  end
  n1 --> n2
  n2 --> n3
  n3 -->|"no"| n2
  n3 -->|"yes"| n4
  n4 --> n5
`],
];
