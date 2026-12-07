import OverlayTrigger from "react-bootstrap/OverlayTrigger";
import Tooltip from "react-bootstrap/Tooltip";
import { BsFillInfoCircleFill } from "react-icons/bs";

const InfoTooltip = ({
  title = "More Information",
  message = "View additional information here.",
  placement = "top",
  iconSize = 16,
  className="",
  style={}
}) => {
  return (
    <OverlayTrigger
      placement={placement}
      delay={{ show: 200, hide: 100 }}
      overlay={
        <Tooltip>
          <strong>{title}</strong>
          <div>{message}</div>
        </Tooltip>
      }
    >
      <span
        className={className}
        style={style}
        aria-label={title}
      >
        <BsFillInfoCircleFill size={iconSize} />
      </span>
    </OverlayTrigger>
  );
};

export default InfoTooltip;
