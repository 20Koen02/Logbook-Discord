UPDATE subcategories
SET milestones = NULL
WHERE json_type(milestones, '$.thresholds') = 'array';
