---
name: deepen-task
description: Deepen an existing task or prompt by identifying expert practice, raw source material, specific methods and tools, and independent evidence of correctness, then rewrite the prompt. Use for "deepen this task", "a deeper version, not a bigger one", or "rewrite this prompt the way a top professional would approach it".
---

# Deepen Task

## Purpose

Turn the user's task into a deeper version while preserving its intended outcome and scope. Apply the four questions below, then rewrite the prompt to ask for exactly that work.

## Instruction

Use the supplied task or the relevant task already in the conversation. If no task can be identified, ask for it.

Depth means approaching the task as a field-leading expert would: going one level beneath the surface to the underlying data, tools, and problems. It differs from speed (the same work faster), altitude (moving up in abstraction to the broader outcome), and range (drawing on other fields). These distinctions provide context; they are not four additional assignments.

Keep the user's constraints. More deliverables, longer prose, extra features, and a broader project do not establish depth. Make the expert improvement concrete for this particular task.

## Format for Skill Output

Return four brief, task-specific answers in the order below, followed by one self-contained, copyable rewritten prompt. Identify proposed sources and tools honestly; naming them does not mean they have been accessed or used.

## Workflow

1. **Expert move:** Say what a top professional in this field would do here that the user is not asking for.
2. **Raw material:** Name the rawest material they would start from instead of what has already been digested for the user. Be specific about the underlying records, observations, source files, measurements, or other primary material appropriate to the task.
3. **Methods and tools:** Name the specific methods and tools they would use, and what each contributes. Avoid vague instructions such as "do deeper research" or "use best practices".
4. **Independent check:** Say what, other than the assistant's or user's opinion, would show the result is right. Identify an observable test, benchmark, source comparison, real outcome, or qualified external judgment suited to the task.

Then rewrite the original prompt to ask for exactly those improvements. Preserve the original objective and constraints. Include necessary source access or missing inputs as requirements rather than pretending they are available. Rewrite the task; execute it only when the user also asks for execution.

## Final Verification

Check that all four answers changed the substance of the rewritten prompt, that its success can be assessed independently, and that the task became deeper without unnecessary expansion.

## Report Format or Wrap-Up

End with the rewritten prompt. No additional process report is needed.
