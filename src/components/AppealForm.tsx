import React, { useState } from "react";
import Link from "next/link";
import {
  button,
  buttonSize,
  card,
  cardBody,
  formControl,
  formLabel,
  formText,
  spinner,
  text,
} from "./appealUi";

interface AppealFormProps {
  onSubmit: (data: {
    reason: string;
    solution: string;
    future: string;
    extra?: string;
  }) => void;
  submitting: boolean;
}

const AppealForm: React.FC<AppealFormProps> = ({
  onSubmit,
  submitting,
}: AppealFormProps) => {
  const [formData, setFormData] = useState({
    reason: "",
    solution: "",
    future: "",
    extra: "",
  });

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault();

    // Validate required fields
    if (
      !formData.reason.trim() ||
      !formData.solution.trim() ||
      !formData.future.trim()
    ) {
      // Display validation error in UI instead of alert
      return;
    }

    const totalLength = Object.values(formData).join("").length;
    if (totalLength > 3600) {
      // Character limit already enforced by disabled button
      return;
    }

    onSubmit(formData);
  };

  const totalChars = Object.values(formData).join("").length;
  const charLimit = 3600;
  const isNearLimit = totalChars > charLimit * 0.8;

  const getCharCountClass = () => {
    if (totalChars > charLimit) return text.danger;
    if (isNearLimit) return text.warning;
    return text.muted;
  };

  return (
    <div className={card()}>
      <div className={cardBody}>
        <form onSubmit={handleSubmit}>
          <div className="mb-6">
            <label htmlFor="reason" className={formLabel}>
              <strong>Do you know why you were banned?</strong>
              <span className={`ms-1 ${text.danger}`}>*</span>
            </label>
            <textarea
              id="reason"
              name="reason"
              value={formData.reason}
              onChange={handleChange}
              required
              className={formControl}
              rows={4}
              placeholder="Please explain what you believe led to your ban..."
            />
          </div>

          <div className="mb-6">
            <label htmlFor="solution" className={formLabel}>
              <strong>Have you taken any steps to make amends?</strong>
              <span className={`ms-1 ${text.danger}`}>*</span>
            </label>
            <textarea
              id="solution"
              name="solution"
              value={formData.solution}
              onChange={handleChange}
              required
              className={formControl}
              rows={4}
              placeholder="Describe any actions you've taken to address the situation..."
            />
          </div>

          <div className="mb-6">
            <label htmlFor="future" className={formLabel}>
              <strong>What will you do to avoid repeating the behavior?</strong>
              <span className={`ms-1 ${text.danger}`}>*</span>
            </label>
            <textarea
              id="future"
              name="future"
              value={formData.future}
              onChange={handleChange}
              required
              className={formControl}
              rows={4}
              placeholder="Explain how you plan to prevent similar issues in the future..."
            />
          </div>

          <div className="mb-6">
            <label htmlFor="extra" className={formLabel}>
              <strong>Anything else you&apos;d like to add?</strong>
              <small className={`ms-2 ${text.muted}`}>(Optional)</small>
            </label>
            <textarea
              id="extra"
              name="extra"
              value={formData.extra}
              onChange={handleChange}
              className={formControl}
              rows={3}
              placeholder="Any additional information or context you'd like to provide..."
            />
          </div>

          <div className="mb-4">
            <small className={formText(getCharCountClass())}>
              Character count: {totalChars}/{charLimit}
              {totalChars > charLimit &&
                " (Response too long - please shorten)"}
              {totalChars <= charLimit &&
                isNearLimit &&
                " (Getting close to limit!)"}
            </small>
          </div>

          <p className={`mb-4 ${formText()}`}>
            TripBot stores your answers with your account and shares them with
            TripSit moderators to review your appeal. See{" "}
            <Link href="/tripbot/privacy#Website_appeals">
              how we handle ban appeals
            </Link>{" "}
            in TripBot&apos;s privacy policy.
          </p>

          <div className="text-center">
            <button
              type="submit"
              disabled={submitting || totalChars > charLimit}
              className={button("primary", buttonSize.largeWide)}
            >
              {submitting ? (
                <>
                  <span
                    className={`me-2 ${spinner("small")}`}
                    aria-hidden="true"
                  ></span>
                  {"Submitting..."}
                </>
              ) : (
                "Submit Appeal"
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default AppealForm;
